'use strict';
// ── NinjaTrader mode (2026-11-02) ───────────────────────────────────────────
// A drop-in replacement for mcp-bridge.js. The app reaches TradingView only through
// that object (callTool, ready, tvConnected, its events), so answering the same
// tools in the same shapes moves every feature at once: the fold, guardrails and
// order gates don't change. Shapes copy tradingview-mcp/src/core/trading.js.
//
// The "chart" here is virtual. Setting a timeframe changes what data_get_ohlcv
// returns and touches nothing on screen.
//
// Orders only reach NinjaTrader through the bridge, which refuses them unless
// bridge.config turns them on. Dry-run is the default here as well as there.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { readBridgeToken } = require('./nt8-feed-client.js');
const { createNt8Market } = require('./nt8-market-client.js');
const { createNt8Source, createBarsQueue } = require('./nt8-market-source.js');
const { computeKeyLevels } = require('./key-levels.js');
// F2: the platform a trader reads and the market's own symbols come from the market profile.
const SW = require('./size-words');
const marketProfile = require('./market-profile');
const P = () => SW.platformName();
const { rootSymbol } = require('./nt8-parity.js');

const MONTH_CODES = 'FGHJKMNQUVXZ';
const IST_OFFSET_MS = 330 * 60 * 1000;
const BARS_CACHE_MS = 2000;
const LEVELS_CACHE_MS = 5000;
const HEARTBEAT_MS = 5000;
const OHLCV_MAX = 1500;

const DRAWING_TOOLS = new Set(['draw_shape', 'draw_remove_one', 'draw_clear', 'trading_refresh_panel_table', 'trading_refresh_orders_table', 'trading_panel_tour', 'trading_probe_order_entry', 'tv_launch', 'chart_manage_indicator']);

const envelope = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

// 'MNQ 12-26' -> 'MNQZ6'
function tvSymbol(contract) {
  const m = String(contract || '').match(/^([A-Z0-9]+)\s+(\d{2})-(\d{2})$/);
  if (!m) return String(contract || '');
  return m[1] + MONTH_CODES[Number(m[2]) - 1] + m[3].slice(-1);
}

function istStamp(utcText) {
  const ms = Date.parse(utcText);
  if (!isFinite(ms)) return '';
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
}

function statusOf(state) {
  const s = String(state || '');
  if (s === 'Filled' || s === 'PartFilled') return 'Filled';
  if (s === 'Cancelled' || s === 'CancelPending' || s === 'CancelSubmitted') return 'Cancelled';
  if (s === 'Rejected') return 'Rejected';
  return 'Working';
}

const sideOf = (action) => (/^(buy)/i.test(String(action)) ? 'Buy' : 'Sell');
const typeOf = (t) => (t === 'StopMarket' || t === 'StopLimit' ? 'Stop Loss' : t === 'Limit' ? 'Take Profit' : String(t || 'Market'));
// Forex (2026-11-17): only a position's own SL/TP rows are exits; the MT5 add-on keys them "sl-<ticket>" /
// "tp-<ticket>". Any other row is a pending ENTRY order (buy/sell limit, stop, stop-limit) and keeps its own type,
// or "no positions + working exit" reads as a broken positions table and the desk stops updating (G28).
// Named as entries so the protection watch (which takes any working 'stop' on the closing side as the position's
// stop) never counts one: on a hedging account a pending sell stop opens a short, it protects nothing.
const PENDING_TYPE = { Limit: 'Limit entry', StopMarket: 'Stop entry', StopLimit: 'Stop limit entry' };
const orderTypeOf = (o) => (marketProfile.profile().market === 'forex' && !/^(sl|tp)-/.test(String(o.order_id || '')) && PENDING_TYPE[o.type]
  ? PENDING_TYPE[o.type] : typeOf(o.type));

// MT5 add-on 1.1 sends the broker's own contract size, tick size and tick value with each position. A forex desk
// remembers them (market-profile), which is what lets it price XAUUSD and a CFD the static table refuses. A
// futures desk ignores them: its values come from the contract table, never from a broker row.
function noteBrokerSpecs(rows) {
  if (marketProfile.profile().market !== 'forex') return;
  for (const p of Array.isArray(rows) ? rows : []) {
    if (p && p.instrument && Number.isFinite(Number(p.contract_size))) marketProfile.registerBrokerSpec(p.instrument, p);
  }
}

const feedRows = {
  positions: (rows) => rows.map((p) => ({
    Symbol: tvSymbol(p.instrument),
    Side: p.quantity > 0 ? 'Buy' : 'Sell',
    Qty: String(Math.abs(p.quantity)),
    'Avg Fill Price': String(p.avg_price),
    // Cloud desk (Connector 1.0): the open_trade result's live price and open P&L, when the bridge has them.
    // IN TRADE reads these from the row, the same fields TradingView's positions table carried.
    ...(Number.isFinite(p.last_price) ? { 'Last Price': String(p.last_price) } : {}),
    ...(Number.isFinite(p.unrealized) ? { 'Unrealized P&L': String(p.unrealized) } : {}),
  })),
  // A fill's real time is its last execution, not when the order was sent.
  orders(rows, executions) {
    const lastFill = {};
    for (const e of executions) if (e.time_utc && (!lastFill[e.order_id] || e.time_utc > lastFill[e.order_id])) lastFill[e.order_id] = e.time_utc;
    return rows.map((o) => ({
      Symbol: tvSymbol(o.instrument),
      Side: sideOf(o.action),
      Type: orderTypeOf(o),
      Qty: String(o.quantity),
      'Filled Qty': o.filled > 0 ? String(o.filled) : '',
      'Avg Fill Price': o.filled > 0 ? String(o.avg_fill_price) : '',
      Status: statusOf(o.state),
      'Stop Price': o.stop_price > 0 ? String(o.stop_price) : '',
      'Limit Price': o.limit_price > 0 ? String(o.limit_price) : '',
      'Update Time': istStamp(lastFill[o.order_id] || o.time_utc),
      'Order ID': o.order_id,
    }));
  },
};

// F2: what the chart reports as its symbol. A futures root becomes the chart's continuous contract (today's
// mapping); a forex root is its own symbol (EURUSD, XAUUSD).
function chartSymbol(root) {
  if (marketProfile.profile().market === 'forex') return root;
  return root === 'MNQ' ? 'CME_MINI:MNQ1!' : 'COMEX:' + root + '1!'; // futures-only: continuous-contract names
}

function periodCode(tf) {
  const t = String(tf || '60').toUpperCase();
  if (t === '1D' || t === 'D') return 'D';
  if (t === '1W' || t === 'W') return 'W';
  if (t === '1M' || t === 'M') return 'M';
  const hours = /^(\d+)H$/.exec(t); // "4H" -> "240": models write timeframes this way
  if (hours) return String(Number(hours[1]) * 60);
  return t;
}

// Cloud desk: the newest levels result older than this is not shown as the price.
const QUOTE_FROM_RESULT_MAX_MS = 10 * 60000;

function createNt8Bridge({ api, market, account, getAccount, onAlert = () => {}, heartbeatMs = HEARTBEAT_MS, log = () => {}, liveOrders = false, quoteRetryMs = 1500 }) {
  const bridge = new EventEmitter();
  const sources = {};
  // 2026-11-03 Account Cards: the account to read can follow the active card.
  const acct = () => (typeof getAccount === 'function' ? String(getAccount() || '') : account);
  bridge.currentAccount = acct;
  const queuedBars = createBarsQueue(market);
  const barsCache = new Map();
  const alerts = new Map();
  let chart = { root: SW.defaultSymbol(), resolution: '60' };
  // 2026-11-03: the trader's instrument. Orders are placed in TradingView, so the app
  // can't see their chart; it follows the instrument of the open position or working
  // order instead, and the trader can set it for the day.
  let home = SW.defaultSymbol();
  bridge.lastFollow = null;
  let timer = null;
  let nextAlertId = 1;
  let lastPrice = null;

  bridge.ready = false;
  bridge.tvConnected = false;
  bridge.marketUp = false; // NinjaTrader answers (bars and quotes), even while the linked account is disconnected
  bridge.lastHealthOkAt = 0;
  bridge.lastProblem = null;

  const sourceFor = (root) => {
    if (!sources[root]) sources[root] = createNt8Source({ market, root, queuedBars });
    return sources[root];
  };
  const source = () => sourceFor(chart.root);

  async function checkHealth() {
    let up = false;
    // 2026-11-03: say WHY in words a trader can act on, for the on-screen
    // warning. A customer can't tell "NinjaTrader closed" from "app broken".
    let problem = null;
    // 2026-11-03: a code and the live details too, so the screen can show the matching fix card.
    let info = { code: null, account: acct(), connection: null, connected: [] };
    try {
      const h = await api.health();
      bridge.marketUp = true;
      // Cloud desk: the bridge says the Connector on the trader's PC has stopped posting.
      if (h && h.connector_quiet) {
        const t = h.connector_last_seen ? new Date(h.connector_last_seen) : null;
        info.lastSeen = t && !isNaN(t) ? istStamp(t.toISOString()) : null;
        info.code = 'nt8-connector-quiet';
        throw Object.assign(new Error('connector quiet'), { quiet: true });
      }
      const list = await api.accounts();
      info.connected = (list.accounts || []).filter((a) => a.connection === 'Connected').map((a) => a.name);
      const mine = (list.accounts || []).find((a) => a.name === acct());
      info.connection = mine ? (mine.connection || null) : null;
      up = !!mine && mine.connection === 'Connected';
      if (up) bridge.lastHealthOkAt = Date.now();
      else if (!mine) { problem = "The linked account isn't in " + P() + '. Check the account name in setup, and ' + (SW.market() === 'forex' ? 'that you are logged in to it in MetaTrader 5.' : 'that its connection is added.'); info.code = 'nt8-account-missing'; }
      else { problem = P() + ' is open, but the account is ' + (mine.connection || 'not connected') + '. ' + SW.reconnectStep(); info.code = 'nt8-account-noconnection'; }
    } catch (e) {
      if (e && e.quiet) {
        problem = 'The PayoutPartner Connector on your PC has not reported' + (info.lastSeen ? ' since ' + info.lastSeen : '') + (SW.market() === 'forex' ? '. Check MetaTrader 5 is open and the PayoutPartner service is running.' : '. Check NinjaTrader is open and the Connector shows Connected.');
      } else {
      bridge.marketUp = false;
      log('nt8 health failed: ' + e.message);
      const msg = String(e && e.message || '');
      const tokenBad = /401|token/i.test(msg);
      info.code = tokenBad ? 'nt8-token' : 'nt8-unreachable';
      problem = tokenBad
        ? P() + "'s add-on rejected the app's key. Re-run setup so both use the same key."
        : "Can't reach " + P() + '. Either ' + P() + " isn't running, or the PayoutPartner add-on isn't loaded. Open " + P() + ', log in, and check the add-on is installed.';
      }
    }
    // Cloud desk: refresh the Connector's results while the bridge answers (the desktop NTBridge has no /watch).
    if (bridge.marketUp && bridge.resultsSupported !== false) {
      try { const w = await api.watch(); bridge.results = w.results || []; bridge.connectorInfo = w.connector || null; bridge.planInfo = w.plan || null; bridge.resultsSupported = true; bridge.emit('results', bridge.results); }
      catch (e) { if (/404|unknown (route|endpoint)/i.test(String(e && e.message))) bridge.resultsSupported = false; }
    }
    bridge.lastProblem = problem;
    bridge.lastProblemInfo = info;
    const was = bridge.tvConnected;
    bridge.tvConnected = up;
    if (up && !was) bridge.emit('tv-connected');
    if (!up && was) bridge.emit('tv-disconnected', P() + ' bridge or account not connected');
    return up;
  }

  async function checkAlerts() {
    if (!alerts.size) return;
    let last;
    try { last = (await market.getQuote(await source().getSymbol())).last; } catch (e) { return; }
    for (const [id, a] of alerts) {
      if (lastPrice !== null && (lastPrice - a.price) * (last - a.price) <= 0 && last !== lastPrice) {
        if (!a.persistent) alerts.delete(id);
        try { onAlert({ id, price: a.price, message: a.message, last }); } catch (e) { log('nt8 alert failed: ' + e.message); }
      }
    }
    lastPrice = last;
  }

  // Move home (and the chart, unless something else has parked it) to a new instrument.
  function moveHome(to, why) {
    if (!to || to === home) return false;
    const from = home;
    home = to;
    if (chart.root === from) chart.root = to;
    bridge.lastFollow = { from, to, why, at: Date.now() };
    bridge.emit('instrument-followed', bridge.lastFollow);
    return true;
  }
  // An open position wins; otherwise a working order. Filled and cancelled orders are history and don't count.
  // F2: an MT5 position is named per ticket (EURUSD#584893555); the chart follows the symbol, not the ticket.
  const rootOfInstrument = (s) => (marketProfile.profile().market === 'forex' ? marketProfile.profile().rootOf(s) : rootSymbol(s));
  function followInstrument(rawPositions, rawOrders) {
    const open = rawPositions.find((p) => p && p.instrument && Number(p.quantity) !== 0);
    if (open) return moveHome(rootOfInstrument(open.instrument), 'position');
    const working = rawOrders.find((o) => o && o.instrument && statusOf(o.state) === 'Working');
    if (working) return moveHome(rootOfInstrument(working.instrument), 'order');
    return false;
  }

  async function accountResult() {
    const [list, pos, ord, exe] = await Promise.all([
      api.accounts(), api.positions(acct()), api.orders(acct()), api.executions(acct()),
    ]);
    const a = (list.accounts || []).find((x) => x.name === acct());
    if (!a) throw new Error('account not found in ' + P());
    const mine = (r) => (r.account === undefined || r.account === acct());
    const positions = feedRows.positions((pos.positions || []).filter(mine));
    const orders = feedRows.orders((ord.orders || []).filter(mine), (exe.executions || []).filter(mine));
    followInstrument((pos.positions || []).filter(mine), (ord.orders || []).filter(mine));
    noteBrokerSpecs((pos.positions || []).filter(mine));
    const total = a.realized_pnl + a.unrealized_pnl;
    return {
      success: true,
      unreadable: [],
      summary: {
        success: true,
        // Balance is net liquidation because TradingView's moves with open P&L, and the drawdown guards rely on that.
        header: Object.assign(
          { accountId: a.name, currency: (marketProfile.profile().market === 'forex' && a.currency) || 'USD', balance: String(a.net_liquidation), equity: String(a.net_liquidation), profit: String(a.unrealized_pnl) },
          // F2: a forex account's true balance (MT5 Balance = CashValue) differs from equity while a trade is open. It
          // rides as `cash` for the screen; `balance` stays equity for the guards, the fold and the staleness check.
          marketProfile.profile().balanceFrom === 'cash' ? { cash: String(a.cash_value) } : {},
          // F2 Task 6: the broker's clock from the MT5 hello, so the forex day rolls at broker midnight.
          marketProfile.profile().market === 'forex' && Number.isFinite(a.server_offset_min) ? { serverOffsetMin: a.server_offset_min } : {},
          // X20: NinjaTrader's cash. NetLiquidation only moves with a price tick, so right after a close it can still
          // hold the closed trade's last open P&L (the nt-day replay: +$2.80 moved between two trades). When flat, the
          // trade fold reads this instead; open, it keeps net liq.
          marketProfile.profile().market !== 'forex' && Number.isFinite(Number(a.cash_value)) ? { flatBalance: String(a.cash_value) } : {}),
        detail: { 'Total P/L': String(total), 'Open P/L': String(a.unrealized_pnl), 'Net Liq': String(a.net_liquidation) },
      },
      positions: { success: true, visible: true, count: positions.length, empty: positions.length === 0, emptyStateText: positions.length ? null : 'There are no open positions', positions },
      orders: { success: true, count: orders.length, empty: orders.length === 0, emptyStateText: orders.length ? null : 'There are no orders', orders,
        // MT5 add-on 1.1 sends its orders, so this table is complete even when empty (protection-watch.ordersKnown)
        ...(a.sends_orders === true ? { known: true } : {}) },
      // F2: a forex desk builds its trades from the deals (deal-trades.js); today's deals for this account, as sent.
      ...(marketProfile.profile().market === 'forex' ? { deals: (exe.executions || []).filter(mine) } : {}),
    };
  }

  async function barsFor(tf, count) {
    const key = chart.root + '|' + tf + '|' + count;
    const hit = barsCache.get(key);
    if (hit && Date.now() - hit.at < BARS_CACHE_MS) return hit.bars;
    const bars = await source().getBars(tf, Math.min(count, OHLCV_MAX));
    barsCache.set(key, { bars, at: Date.now() });
    return bars;
  }

  // The app reads lines, labels and boxes together, so they share one calculation.
  // 2026-11-03: memo per instrument, so Level Watch can read a named one while the chart is parked elsewhere.
  const levelsMemos = new Map();
  function levelsFor(root) {
    const hit = levelsMemos.get(root);
    if (hit && Date.now() - hit.at < LEVELS_CACHE_MS) return hit.result;
    const result = (async () => {
      const name = await sourceFor(root).getSymbol();
      const [h1, m15, m5] = await Promise.all([queuedBars(name, '60', 1200), queuedBars(name, '15', 300), queuedBars(name, '5', 400)]);
      return Object.assign(computeKeyLevels({ h1, m15, m5 }), { m15 });
    })();
    levelsMemos.set(root, { at: Date.now(), result });
    result.catch(() => { levelsMemos.delete(root); });
    return result;
  }
  const levels = () => levelsFor(chart.root);

  // Cloud desk (2026-11-18): the bars stay on the trader's PC, so the chart reads answer from what the add-on
  // worked out there. Without this Jessi's level and bar tools failed and she said no levels came back while the
  // header showed them. A check the add-on has not sent is said as such, never filled in.
  const cloud = () => bridge.resultsSupported === true;
  function connectorLevels() {
    const lv = bridge.resultFor('levels', chart.root, QUOTE_FROM_RESULT_MAX_MS);
    return lv && lv.data && Array.isArray(lv.data.levels) ? lv : null;
  }
  const NO_LEVELS = () => ({ success: false, error: 'no levels from your add-on in the last 10 minutes' });
  function connectorRead() {
    const lv = connectorLevels();
    const bs = bridge.resultFor('bias', chart.root, QUOTE_FROM_RESULT_MAX_MS);
    const d = bs && bs.data;
    return {
      symbol: chart.root, source: 'connector',
      price: lv && Number.isFinite(Number(lv.data.last)) ? Number(lv.data.last) : null,
      age_s: lv ? Math.round((Date.now() - Date.parse(lv.at)) / 1000) : null,
      levels: lv ? lv.data.levels.map((l) => ({ label: l.label || l.key, price: Number(l.price), status: l.status || 'untouched' })) : [],
      bias: d ? { trend4h: d.trend4h || null, trend1h: (d.trend1h && d.trend1h.label) || null,
        structure1h: (d.htf && d.htf.structure1h) || null, structure15m: (d.htf && d.htf.structure15m) || null }
        : 'not sent by your add-on yet (the 4H/1H/15M read needs the bias check)',
    };
  }

  async function placeOrder(a) {
    const root = a.symbol ? rootSymbol(a.symbol) : chart.root;
    const sendLive = liveOrders && a.dryRun !== true;
    const instrument = await sourceFor(root).getSymbol();
    if (a.kind === 'flatten' || a.kind === 'reduce') {
      if (!sendLive) return { success: false, error: 'live orders are off, so the position was not closed' };
      const c = await api.closePosition({ instrument, qty: a.qty });
      return c.ok ? { success: true, submittedLabel: 'close ' + a.qty } : { success: false, error: c.reason || 'close refused by the bridge' };
    }
    const requestId = String(a.requestId || crypto.randomUUID());
    let r;
    try {
      r = await api.placeOrder({ requestId, instrument, side: a.side, qty: a.qty, stop: a.stopPrice, target: a.targetPrice, dryRun: !sendLive });
    } catch (e) {
      // The reply was lost, which says nothing about the order. Look before calling it failed.
      const book = await api.orders(acct()).catch(() => ({ orders: [] }));
      const found = (book.orders || []).find((o) => o.name === 'PP-' + requestId.slice(0, 8));
      if (found && found.state !== 'Rejected') return { success: true, submittedLabel: `${a.side} ${a.qty}`, orderId: found.order_id, unverified: true };
      return { success: false, error: 'no reply from the bridge, and no order found. Check ' + P() + ' before trying again: ' + e.message };
    }
    if (!r.ok) return { success: false, error: r.reason || 'order refused by the bridge' };
    // A dry run the caller didn't ask for must never look like a fill.
    if (!r.submitted && a.dryRun !== true) return { success: false, error: 'dry run: order checked but not sent, because live orders are off' };
    return { success: true, submittedLabel: `${a.side} ${a.qty}`, orderId: r.order_id || null, dryRun: !r.submitted, stopPrice: a.stopPrice != null ? a.stopPrice : null, targetPrice: a.targetPrice != null ? a.targetPrice : null };
  }

  const tools = {
    trading_get_account: accountResult,
    trading_get_positions: async () => (await accountResult()).positions,
    trading_get_orders: async (a) => {
      const orders = (await accountResult()).orders;
      if (!a.status) return orders;
      const want = String(a.status).toLowerCase();
      const rows = orders.orders.filter((o) => o.Status.toLowerCase() === want);
      return { ...orders, orders: rows, count: rows.length, empty: rows.length === 0 };
    },
    trading_ensure_panel_ready: async () => ({ success: true, alreadyMounted: true }),
    trading_get_account_summary: async () => (await accountResult()).summary,
    quote_get: async () => {
      // Cloud desk (2026-11-13): no price feed here (the bridge refuses /quote). The header price comes from
      // the Connector's newest levels result, the same price Level Watch uses; age_ms lets the page grey it.
      if (bridge.resultsSupported === true) {
        const lv = bridge.resultFor('levels', chart.root, QUOTE_FROM_RESULT_MAX_MS);
        const last = lv && lv.data ? Number(lv.data.last) : NaN;
        if (!Number.isFinite(last)) return { success: false, error: 'no price from the Connector in the last 10 minutes' };
        return { success: true, symbol: chart.root, last, close: last, age_ms: Date.now() - Date.parse(lv.at), source: 'connector' };
      }
      const name = await source().getSymbol();
      // The bridge starts a quote subscription on the first request, so the first read can be empty.
      let q;
      try { q = await market.getQuote(name); } catch (e) {
        await new Promise((resolve) => setTimeout(resolve, quoteRetryMs));
        q = await market.getQuote(name);
      }
      return { success: true, symbol: name, last: q.last, close: q.last, bid: q.bid, ask: q.ask, age_ms: q.ageMs };
    },
    symbol_info: async () => ({ success: true, symbol: await source().getSymbol() }),
    tv_health_check: async () => ({ success: true, connected: await checkHealth() }),
    chart_get_state: async () => ({ success: true, symbol: chartSymbol(chart.root), resolution: chart.resolution, timeframe: chart.resolution, studies: [] }),
    chart_set_timeframe: async (a) => { chart.resolution = String(a.timeframe); return { success: true, resolution: chart.resolution }; },
    chart_set_symbol: async (a) => { chart.root = rootSymbol(a.symbol); return { success: true, symbol: a.symbol }; },
    data_get_ohlcv: async (a) => {
      // 2026-11-06: a timeframe argument reads that timeframe and leaves the chart where it is,
      // so Jessi can check 4H or daily structure on her own.
      if (cloud()) return { success: false, error: 'bars stay on the trader\'s PC; connector_read is what the add-on worked out from them', connector_read: connectorRead() };
      const bars = await barsFor(periodCode(a.timeframe || chart.resolution), Number(a.count) || 100);
      if (a.summary) {
        const last = bars[bars.length - 1];
        return { success: true, bar_count: bars.length, close: last.close, high: Math.max(...bars.map((b) => b.high)), low: Math.min(...bars.map((b) => b.low)) };
      }
      return { success: true, bar_count: bars.length, bars };
    },
    data_get_study_values: async () => ({ success: true, studies: [] }),
    data_get_pine_lines: async () => {
      if (cloud()) {
        const lv = connectorLevels();
        return lv ? { success: true, study_count: 1, studies: [{ name: 'Add-on levels', total_lines: lv.data.levels.length, horizontal_levels: lv.data.levels.map((x) => Number(x.price)) }] } : NO_LEVELS();
      }
      const l = await levels();
      const vals = [l.weekOpen, l.monthOpen, l.pdh, l.pdl, l.pwh, l.pwl, ...l.swingHighs, ...l.swingLows].filter((v) => v !== null);
      return { success: true, study_count: 1, studies: [{ name: P() + ' levels', total_lines: vals.length, horizontal_levels: vals }] };
    },
    data_get_pine_labels: async () => {
      if (cloud()) {
        const lv = connectorLevels();
        if (!lv) return NO_LEVELS();
        const labels = connectorRead().levels.map((x) => ({ text: x.label, price: x.price, status: x.status }));
        return { success: true, study_count: 1, last: Number(lv.data.last), studies: [{ name: 'Add-on levels', total_labels: labels.length, labels }] };
      }
      const l = await levels();
      const named = [['W.O.', l.weekOpen], ['M.O.', l.monthOpen], ['PDH', l.pdh], ['PDL', l.pdl], ['PWH', l.pwh], ['PWL', l.pwl]].filter(([, v]) => v !== null);
      return { success: true, study_count: 1, studies: [{ name: P() + ' levels', total_labels: named.length, labels: named.map(([text, price]) => ({ text, price })) }] };
    },
    data_get_pine_boxes: async () => {
      if (cloud()) return { success: true, study_count: 0, studies: [] }; // zones are not sent by the add-on
      const l = await levels();
      const zones = [...l.sessions.map((s) => ({ high: s.high, low: s.low })), ...l.fvgs.map((f) => ({ high: f.gapHigh, low: f.gapLow }))];
      return { success: true, study_count: 1, studies: [{ name: P() + ' levels', total_boxes: zones.length, zones }] };
    },
    alert_create: async (a) => {
      const id = nextAlertId++;
      alerts.set(id, { price: Number(a.price), message: a.message || '', persistent: a.persistent === true });
      return { success: true, alert_id: id, id, actual_price: Number(a.price) };
    },
    alert_delete: async (a) => {
      if (a.delete_all) alerts.clear();
      for (const id of [...(a.alert_ids || []), a.alert_id].filter((x) => x != null)) alerts.delete(Number(id));
      return { success: true };
    },
    alert_list: async () => ({ success: true, alerts: [...alerts].map(([id, x]) => ({ alert_id: id, ...x })) }),
    replay_status: async () => ({ success: true, is_replay_started: false }),
    replay_stop: async () => ({ success: true }),
    trading_place_market_order: placeOrder,
    trading_cancel_order: async (a) => {
      const r = await api.cancelOrder(a.orderId || a.order_id);
      return r.ok ? { success: true } : { success: false, error: r.reason || 'cancel refused' };
    },
  };

  bridge.checkHealth = checkHealth;
  // 2026-11-03 Account Cards: the accounts NinjaTrader can see, for picking one by name.
  bridge.listAccounts = async () => ((await api.accounts()).accounts || []).map((a) => ({ name: a.name, connection: a.connection || null }));
  // 2026-11-03 Account Radar: every account with its balance, and any account's positions. Read only.
  bridge.listAccountsFull = async () => ((await api.accounts()).accounts || []).map((a) => ({ name: a.name, connection: a.connection || null, net_liquidation: Number(a.net_liquidation) || 0,
    // The forex history fill files each past trade on its broker's own day. Only when an MT5 hello said the clock.
    ...(Number.isFinite(a.server_offset_min) ? { server_offset_min: a.server_offset_min } : {}) }));
  bridge.executionsFor = async (name) => ((await api.executions(name)).executions || []).filter((e) => e.account === undefined || e.account === name);
  // Every fill the bridge holds (the cloud desk's stand-in for the journal files); [] where unsupported.
  bridge.journalFills = async () => { try { return (await api.journal()).executions || []; } catch (_) { return []; } };
  bridge.positionsFor = async (name) => ((await api.positions(name)).positions || []).filter((p) => p.account === undefined || p.account === name);
  // 2026-11-03: read-only bars for the morning recap's overnight view. Leaves the virtual chart's timeframe alone.
  bridge.getBars = (root, tf, count) => sourceFor(root || chart.root).getBars(tf, Math.min(Number(count) || 100, OHLCV_MAX));
  // Level Watch input for a named instrument: key levels, 15m bars and the last price. Read only.
  bridge.getLevelWatchInput = async (root) => {
    const r = root || home;
    const src = sourceFor(r);
    const [key, last] = await Promise.all([levelsFor(r), src.getQuote()]);
    return { root: r, key, m15: key.m15, last };
  };
  // Cloud desk (Connector 1.0): the newest result of a template for an instrument, or null. Refreshed with health.
  bridge.results = [];
  bridge.resultsSupported = null;
  bridge.connectorInfo = null;
  bridge.planInfo = null; // cloud desk: the trial or plan state from the bridge (desk_plan), or null when unknown
  // `where` (optional) narrows by the result's data, e.g. (d) => d.tf === 15 for one engulf timeframe (Phase 4).
  bridge.resultFor = (template, root, maxAgeMs = 120000, where = null) => {
    const r = rootSymbol(root || home);
    const hit = (bridge.results || []).filter((x) => x.template === template && rootSymbol((x.data && x.data.instrument) || x.instrument || '') === r && (!where || where(x.data || {})))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    return hit && Date.now() - Date.parse(hit.at) <= maxAgeMs ? hit : null;
  };
  // Every excursion result held (one per closed trade), newest first.
  bridge.excursions = () => (bridge.results || []).filter((x) => x.template === 'excursion' && x.data);
  // The trader's My rules from the web app, one row per account; [] where unsupported.
  bridge.webRules = async () => { try { return (await api.rules()).accounts || []; } catch (_) { return []; } };
  // RB4d: save one account's rulebook to the server; answers the server's word (saved, no_account, ...) or 'failed'.
  bridge.saveRulebook = async (account, rulebook) => { try { return (await api.saveRulebook(account, rulebook)).result || 'failed'; } catch (_) { return 'failed'; } };
  // Feedback from inside the desk (2026-11-19): sends one note; answers { id, at } where `at` is the SERVER's own
  // timestamp, which is what the trader is shown. Throws on any failure, so the desk can say it did not send
  // rather than claim it did.
  bridge.sendFeedback = async (kind, message, context) => {
    const r = await api.sendFeedback({ kind, message, context });
    if (!r || r.result === 'unsupported') throw new Error('this desk cannot send feedback');
    return r;
  };
  // X38 (2026-11-20): store this desk's Engulf / FVG timeframes in the cloud, so the add-on computes them.
  // Answers 'saved', 'unsupported' (desktop bridge or the server lacks the function) or 'failed'.
  bridge.saveChartTfs = async (tfs) => { try { return (await api.saveChartTfs(tfs)).result || 'failed'; } catch (_) { return 'failed'; } };
  // Guide once per user (2026-11-19): the user's "guide seen" time from the cloud (ms), null = not seen,
  // undefined = unknown (desktop bridge, no desk key, or the server lacks the function). mark=true sets it.
  bridge.guideSeen = async (mark) => {
    try { const r = await api.guide(!!mark); if (r.unsupported) return undefined; const t = Date.parse(r.seen_at); return Number.isFinite(t) ? t : null; }
    catch (_) { return undefined; }
  };
  bridge.homeRoot = () => home;
  // The instrument the virtual chart shows right now (chart_set_symbol moves it, e.g. PO3's secondary watch).
  bridge.chartRoot = () => chart.root;
  bridge.setHome = (root) => moveHome(rootSymbol(root || SW.defaultSymbol()), 'trader');
  bridge.checkAlerts = checkAlerts;
  bridge.alertsCount = () => alerts.size;

  bridge.start = async () => {
    bridge.ready = true;
    bridge.emit('connected', { name: 'nt8-bridge' });
    await checkHealth();
    if (heartbeatMs > 0) {
      timer = setInterval(() => { checkHealth(); checkAlerts(); }, heartbeatMs);
      timer.unref();
    }
  };

  bridge.stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
    bridge.ready = false;
    bridge.tvConnected = false;
  bridge.marketUp = false; // NinjaTrader answers (bars and quotes), even while the linked account is disconnected
  };

  bridge.callTool = async (name, args = {}) => {
    if (DRAWING_TOOLS.has(name)) return envelope({ success: true, skipped: 'not used in ' + P() + ' mode' });
    const tool = tools[name];
    if (!tool) return envelope({ success: false, error: name + ' is not available in ' + P() + ' mode' });
    try {
      return envelope(await tool(args));
    } catch (e) {
      return envelope({ success: false, error: e.message });
    }
  };

  return bridge;
}

function createNt8Api({ port = 8765, token, timeoutMs = 10000 }) {
  // `body` (2026-11-19, feedback): a JSON body when the route takes one. Feedback text runs to thousands of
  // characters, which does not belong in a query string.
  async function call(method, route, body) {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method,
      headers: body === undefined ? { 'X-Bridge-Token': token } : { 'X-Bridge-Token': token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs) });
    const out = await res.json().catch(() => ({}));
    if (res.status !== 200) throw new Error(out.reason || out.error || 'bridge returned HTTP ' + res.status);
    return out;
  }
  const q = (obj) => Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  const forAccount = (account, extra = {}) => q({ account, ...extra });
  return {
    health: () => call('GET', '/health'),
    accounts: () => call('GET', '/accounts'),
    positions: (a) => call('GET', '/positions?' + forAccount(a)),
    orders: (a) => call('GET', '/orders?' + forAccount(a, { working_only: 'false' })),
    executions: (a) => call('GET', '/executions?' + forAccount(a, { limit: 500 })),
    journal: () => call('GET', '/journal'), // cloud bridge only; the desktop NTBridge answers 404
    watch: () => call('GET', '/watch'), // cloud bridge only (Connector 1.0 results)
    rules: () => call('GET', '/rules'), // cloud bridge only (My rules from the web app)
    saveRulebook: (account, rulebook) => call('POST', '/rulebook?' + q({ account, rulebook: JSON.stringify(rulebook) })), // cloud bridge only (RB4d)
    guide: (mark) => call(mark ? 'POST' : 'GET', '/guide'), // cloud bridge only (guide once per user)
    sendFeedback: (f) => call('POST', '/feedback', f), // cloud bridge only (desk feedback -> admin)
    saveChartTfs: (t) => call('POST', '/chart-tfs', t), // cloud bridge only (X38 chosen timeframes)
    alerts: (minutes) => call('GET', '/alerts?since_minutes=' + encodeURIComponent(minutes || 1440)),
    placeOrder: (o) => call('POST', '/order?' + q({ request_id: o.requestId, instrument: o.instrument, side: o.side, qty: o.qty, stop: o.stop, target: o.target, dry_run: o.dryRun ? 1 : 0 })),
    closePosition: (o) => call('POST', '/close?' + q({ instrument: o.instrument, qty: o.qty })),
    cancelOrder: (id) => call('POST', '/cancel?' + q({ order_id: id })),
  };
}

// What server.js loads when NT8_MODE=1. Fails loudly at start without a token or account.
function createNt8BridgeFromConfig({ configPath, log, onAlert }) {
  const bridgeConfig = path.join(os.homedir(), 'Documents', 'NinjaTrader 8', 'bridge', 'bridge.config'); // futures-only: the desktop NinjaTrader bridge
  const token = readBridgeToken(bridgeConfig);
  const readAccount = () => { try { return String(JSON.parse(fs.readFileSync(configPath, 'utf8')).nt8Account || ''); } catch (e) { return ''; } };
  const account = readAccount();
  if (!token || !account) throw new Error('NinjaTrader mode needs the bridge token and config key nt8Account'); // futures-only: the desktop NinjaTrader bridge
  // Re-read at most every 2 s, so switching account cards switches what is read without a restart.
  let cached = account, cachedAt = Date.now();
  const getAccount = () => { if (Date.now() - cachedAt > 2000) { cached = readAccount() || cached; cachedAt = Date.now(); } return cached; };
  // NT8_BRIDGE_PORT (2026-11-12): the desk test harness runs its own bridge beside a live NinjaTrader
  // that already holds 8765. Unset, the port is 8765 as before.
  const port = Number(process.env.NT8_BRIDGE_PORT) || 8765;
  return createNt8Bridge({ api: createNt8Api({ port, token }), market: createNt8Market({ port, token }), account, getAccount, log, onAlert, liveOrders: process.env.NT8_ORDERS_LIVE === '1' });
}

module.exports = { createNt8Bridge, createNt8Api, createNt8BridgeFromConfig, tvSymbol, istStamp, statusOf, feedRows, noteBrokerSpecs };
