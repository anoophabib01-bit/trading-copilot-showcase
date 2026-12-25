'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNt8Bridge, tvSymbol, istStamp, statusOf, feedRows } = require('../nt8-tool-adapter.js');
const tvFeed = require('../tv-broker-feed.js');

const ACCOUNT = 'TEST-ACCOUNT';
const parse = (r) => JSON.parse(r.content[0].text);
const bars = (n = 3) => Array.from({ length: n }, (_, i) => ({ time: 1000 + i * 300, open: 100, high: 101, low: 99, close: 100, volume: 1 }));

function fakeApi(over = {}) {
  const calls = [];
  return {
    calls,
    health: async () => ({ ok: true, version: '1.3.0' }),
    accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Connected', cash_value: 24947.5, net_liquidation: 24940, realized_pnl: -52.5, unrealized_pnl: -7.5 }] }),
    positions: async () => ({ positions: [{ account: ACCOUNT, instrument: 'MNQ 12-26', quantity: -3, side: 'Short', avg_price: 28753.5 }] }),
    orders: async () => ({ orders: [{ account: ACCOUNT, instrument: 'MNQ 12-26', order_id: 'o1', state: 'Filled', action: 'SellShort', type: 'Market', quantity: 3, filled: 3, avg_fill_price: 28753.5, time_utc: '2026-11-02T12:23:33.000Z' }] }),
    executions: async () => ({ executions: [{ order_id: 'o1', time_utc: '2026-11-02T12:23:43.000Z' }] }),
    placeOrder: async (o) => { calls.push(['place', o]); return { ok: true, submitted: true, order_id: 'n1' }; },
    cancelOrder: async (id) => { calls.push(['cancel', id]); return { ok: true }; },
    ...over,
  };
}
const fakeMarket = (over = {}) => ({
  calls: [],
  frontContract: async (r) => ({ contract: r + ' 12-26' }),
  getBars: async function (c, tf, n, o) { this.calls.push([c, tf, n, o]); return bars(n > 3 ? 3 : n); },
  getQuote: async () => ({ last: 28759, bid: 28758.75, ask: 28759.25, ageMs: 40 }),
  ...over,
});
const bridge = (over = {}) => createNt8Bridge({ api: fakeApi(over.api), market: fakeMarket(over.market), account: ACCOUNT, onAlert: over.onAlert, heartbeatMs: 0 });

test('contract names become TradingView style', () => {
  assert.equal(tvSymbol('MNQ 12-26'), 'MNQZ6');
  assert.equal(tvSymbol('MGC 02-27'), 'MGCG7');
});

test('update time is IST text the feed can parse', () => {
  assert.equal(istStamp('2026-11-02T12:23:43.000Z'), '2026-11-02 17:53:43');
});

test('NinjaTrader order states map to the panel words', () => {
  assert.equal(statusOf('Filled'), 'Filled');
  assert.equal(statusOf('PartFilled'), 'Filled');
  assert.equal(statusOf('Cancelled'), 'Cancelled');
  assert.equal(statusOf('Rejected'), 'Rejected');
  assert.equal(statusOf('Accepted'), 'Working');
});

test('trading_get_account has the shape the fold reads', async () => {
  const b = bridge();
  await b.start();
  const r = parse(await b.callTool('trading_get_account', {}));
  assert.equal(r.success, true);
  assert.equal(r.summary.header.accountId, ACCOUNT);
  assert.equal(tvFeed.parseBalance(tvFeed.headerBalanceRaw(r.summary.header)), 24940);
  assert.deepEqual(r.positions.positions[0], { Symbol: 'MNQZ6', Side: 'Sell', Qty: '3', 'Avg Fill Price': '28753.5' });
  assert.equal(r.positions.success, true);
  assert.equal(r.orders.orders[0].Status, 'Filled');
  assert.equal(r.orders.orders[0]['Update Time'], '2026-11-02 17:53:43');
  b.stop();
});

test('broker P&L reads through the existing parser', async () => {
  const b = bridge();
  await b.start();
  const r = parse(await b.callTool('trading_get_account', {}));
  const pnl = tvFeed.readBrokerPnl(r.summary);
  assert.deepEqual([pnl.totalPnl, pnl.openPnl], [-60, -7.5]);
  b.stop();
});

test('a filled order row counts as filled for the walk', () => {
  const rows = feedRows.orders([{ instrument: 'MNQ 12-26', order_id: 'o1', state: 'Filled', action: 'Buy', type: 'Market', quantity: 1, filled: 1, avg_fill_price: 100, time_utc: '2026-11-02T12:00:00.000Z' }], []);
  assert.equal(rows[0]['Filled Qty'], '1');
  assert.equal(rows[0]['Avg Fill Price'], '100');
  assert.equal(rows[0].Side, 'Buy');
});

test('only the pinned account appears', async () => {
  const b = bridge({ api: { positions: async () => ({ positions: [{ account: 'OTHER', instrument: 'MNQ 12-26', quantity: 5, avg_price: 1 }] }) } });
  await b.start();
  assert.equal(parse(await b.callTool('trading_get_account', {})).positions.positions.length, 0);
  b.stop();
});

test('the virtual chart follows the timeframe, and bars come from it', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await b.callTool('chart_set_timeframe', { timeframe: '15' });
  assert.equal(parse(await b.callTool('chart_get_state', {})).resolution, '15');
  const r = parse(await b.callTool('data_get_ohlcv', { count: 3, summary: false }));
  assert.equal(r.bars.length, 3);
  assert.deepEqual(market.calls[0], ['MNQ 12-26', '15', 3, { forming: true }]);
  b.stop();
});

test('daily and weekly chart codes map to bar codes', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await b.callTool('chart_set_timeframe', { timeframe: '1D' });
  await b.callTool('data_get_ohlcv', { count: 2 });
  assert.equal(market.calls[0][1], 'D');
  b.stop();
});

test('bars for a named timeframe, without moving the chart', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await b.callTool('chart_set_timeframe', { timeframe: '60' });
  await b.callTool('data_get_ohlcv', { timeframe: '240', count: 3 });
  await b.callTool('data_get_ohlcv', { timeframe: '4H', count: 2 });
  await b.callTool('data_get_ohlcv', { timeframe: 'D', count: 2 });
  assert.deepEqual(market.calls.map((c) => c[1]), ['240', '240', 'D']);
  assert.equal(parse(await b.callTool('chart_get_state', {})).resolution, '60');
  b.stop();
});

test('the virtual chart can move to gold', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await b.callTool('chart_set_symbol', { symbol: 'COMEX:MGC1!' });
  await b.callTool('data_get_ohlcv', { count: 2 });
  assert.equal(market.calls[0][0], 'MGC 12-26');
  assert.match(parse(await b.callTool('chart_get_state', {})).symbol, /MGC/);
  b.stop();
});

test('quote_get carries a last price the app parser can read', async () => {
  const b = bridge();
  await b.start();
  const r = await b.callTool('quote_get', {});
  assert.match(r.content[0].text, /"last":28759/);
  b.stop();
});

// Cloud desk (2026-11-13): no price feed, so the header price comes from the Connector's levels result,
// the same price Level Watch already uses. age_ms lets the page grey the dot when it is old.
test('cloud desk: quote_get answers from the freshest levels result', async () => {
  const b = bridge();
  await b.start();
  b.resultsSupported = true;
  const at = (agoMs) => new Date(Date.now() - agoMs).toISOString();
  b.results = [
    { template: 'levels', instrument: 'MNQ', at: at(90000), data: { instrument: 'MNQ', last: 28400 } },
    { template: 'levels', instrument: 'MNQ', at: at(30000), data: { instrument: 'MNQ', last: 28412.25 } },
    { template: 'levels', instrument: 'MGC', at: at(1000), data: { instrument: 'MGC', last: 4100 } },
  ];
  const q = parse(await b.callTool('quote_get', {}));
  assert.equal(q.last, 28412.25);
  assert.equal(q.symbol, 'MNQ');
  assert.ok(q.age_ms >= 30000 && q.age_ms < 60000);
  b.results = [{ template: 'levels', instrument: 'MNQ', at: at(11 * 60000), data: { instrument: 'MNQ', last: 28400 } }];
  const old = await b.callTool('quote_get', {});
  assert.match(old.content[0].text, /no price from the Connector/);
  b.stop();
});

test('Pine reads return calculated levels', async () => {
  const b = bridge();
  await b.start();
  const labels = parse(await b.callTool('data_get_pine_labels', {}));
  assert.equal(labels.success, true);
  assert.equal(labels.studies[0].name, 'NinjaTrader 8 levels');
  b.stop();
});

// Cloud desk (2026-11-18): Jessi said "no levels come back" while the header showed Asia Low from the add-on's
// levels result: her chart tools still asked for bars, which stay on the trader's PC. They now read the results.
test('cloud desk: level and bar reads answer from the Connector results', async () => {
  const b = bridge();
  await b.start();
  b.resultsSupported = true;
  b.setHome('XAUUSD');
  const at = new Date(Date.now() - 20000).toISOString();
  b.results = [{ template: 'levels', instrument: 'XAUUSD', at, data: { instrument: 'XAUUSD', last: 3861.19,
    levels: [{ key: 'asia_low', label: 'Asia Low', price: 3843.43, status: 'untouched' }, { key: 'pdh', label: 'PDH', price: 3880.5, status: 'broken' }] } }];
  const labels = parse(await b.callTool('data_get_pine_labels', {}));
  assert.equal(labels.success, true);
  assert.deepEqual(labels.studies[0].labels[0], { text: 'Asia Low', price: 3843.43, status: 'untouched' });
  assert.deepEqual(parse(await b.callTool('data_get_pine_lines', {})).studies[0].horizontal_levels, [3843.43, 3880.5]);
  const ohlcv = parse(await b.callTool('data_get_ohlcv', { timeframe: '240' }));
  assert.equal(ohlcv.success, false);
  assert.equal(ohlcv.connector_read.price, 3861.19);
  assert.equal(ohlcv.connector_read.levels.length, 2);
  assert.match(ohlcv.connector_read.bias, /not sent/);
  b.results.push({ template: 'bias', instrument: 'XAUUSD', at, data: { instrument: 'XAUUSD', trend4h: 'bearish', trend1h: { label: 'WEAK_BEAR' }, htf: { structure1h: 'bearish', structure15m: 'ranging' } } });
  const read = parse(await b.callTool('data_get_ohlcv', { summary: true })).connector_read;
  assert.deepEqual(read.bias, { trend4h: 'bearish', trend1h: 'WEAK_BEAR', structure1h: 'bearish', structure15m: 'ranging' });
  b.results = [];
  assert.match(parse(await b.callTool('data_get_pine_labels', {})).error, /no levels from your add-on/);
  b.stop();
});

test('drawing succeeds quietly, so callers carry on', async () => {
  const b = bridge();
  await b.start();
  assert.equal(parse(await b.callTool('draw_shape', {})).success, true);
  b.stop();
});

test('a tool with no NinjaTrader version fails clearly', async () => {
  const b = bridge();
  await b.start();
  const r = parse(await b.callTool('capture_screenshot', {}));
  assert.equal(r.success, false);
  assert.match(r.error, /NinjaTrader 8 mode/);
  b.stop();
});

test('a broken bridge read fails the tool, never throws past it', async () => {
  const b = bridge({ api: { accounts: async () => { throw new Error('bridge down'); } } });
  await b.start();
  const r = parse(await b.callTool('trading_get_account', {}));
  assert.equal(r.success, false);
  assert.match(r.error, /bridge down/);
  b.stop();
});

test('connected only when the bridge answers and the account is connected', async () => {
  const b = bridge();
  await b.start();
  assert.equal(b.ready, true);
  assert.equal(b.tvConnected, true);
  b.stop();
  const down = bridge({ api: { accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Disconnected' }] }) } });
  await down.start();
  assert.equal(down.tvConnected, false);
  down.stop();
});

test('prices stay readable while the linked account is disconnected', async () => {
  const down = bridge({ api: { accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'NoConnection' }] }) } });
  await down.start();
  assert.equal(down.tvConnected, false);
  assert.equal(down.marketUp, true);
  down.stop();
  const gone = bridge({ api: { health: async () => { throw new Error('NT8 bridge unreachable'); } } });
  await gone.start().catch(() => {});
  assert.equal(gone.marketUp, false);
  gone.stop();
});

test('connection changes raise the same events as the TradingView bridge', async () => {
  let up = true;
  const b = bridge({ api: { health: async () => { if (!up) throw new Error('down'); return { ok: true }; } } });
  const seen = [];
  b.on('tv-connected', () => seen.push('up'));
  b.on('tv-disconnected', () => seen.push('down'));
  await b.start();
  up = false;
  await b.checkHealth();
  assert.deepEqual(seen, ['up', 'down']);
  b.stop();
});

test('a price alert fires once when price crosses it', async () => {
  const fired = [];
  let last = 100;
  const market = fakeMarket({ getQuote: async () => ({ last, ageMs: 1 }) });
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0, onAlert: (a) => fired.push(a) });
  await b.start();
  const made = parse(await b.callTool('alert_create', { condition: 'crossing', price: 105, message: 'level' }));
  await b.checkAlerts();
  last = 106;
  await b.checkAlerts();
  await b.checkAlerts();
  assert.equal(fired.length, 1);
  assert.equal(fired[0].message, 'level');
  assert.ok(made.alert_id);
  b.stop();
});

test('a deleted alert does not fire', async () => {
  const fired = [];
  let last = 100;
  const market = fakeMarket({ getQuote: async () => ({ last, ageMs: 1 }) });
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0, onAlert: (a) => fired.push(a) });
  await b.start();
  const made = parse(await b.callTool('alert_create', { price: 105, message: 'x' }));
  await b.checkAlerts();
  await b.callTool('alert_delete', { alert_id: made.alert_id });
  last = 106;
  await b.checkAlerts();
  assert.equal(fired.length, 0);
  b.stop();
});

test('the three Pine reads share one level calculation', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await Promise.all([b.callTool('data_get_pine_lines'), b.callTool('data_get_pine_labels'), b.callTool('data_get_pine_boxes')]);
  assert.equal(market.calls.length, 3); // 60m, 15m and 5m, once each
  b.stop();
});

test('an empty table says so, because a blank one reads as unreadable', async () => {
  const b = bridge({ api: { positions: async () => ({ positions: [] }), orders: async () => ({ orders: [] }) } });
  await b.start();
  const r = parse(await b.callTool('trading_get_account', {}));
  assert.ok(r.positions.emptyStateText);
  assert.ok(r.orders.emptyStateText);
  b.stop();
});

test('a table with rows has no empty message', async () => {
  const b = bridge();
  await b.start();
  assert.equal(parse(await b.callTool('trading_get_account', {})).positions.emptyStateText, null);
  b.stop();
});

test('the first quote waits briefly for the bridge subscription', async () => {
  let n = 0;
  const market = fakeMarket({ getQuote: async () => { n++; if (n === 1) throw new Error('no market data yet'); return { last: 5, ageMs: 1 }; } });
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0, quoteRetryMs: 1 });
  await b.start();
  assert.equal(parse(await b.callTool('quote_get', {})).last, 5);
  b.stop();
});

test('the balance moves with open P&L, as guards expect', async () => {
  const b = bridge();
  await b.start();
  const r = parse(await b.callTool('trading_get_account', {}));
  assert.equal(r.summary.detail['Net Liq'], '24940');
  b.stop();
});

test('a close is refused while live orders are off', async () => {
  const b = bridge();
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { kind: 'flatten', side: 'buy', qty: 3 }));
  assert.equal(r.success, false);
  b.stop();
});

test('the status filter works and working brackets carry their prices', async () => {
  const orders = async () => ({ orders: [
    { account: ACCOUNT, instrument: 'MNQ 12-26', order_id: 's', state: 'Accepted', action: 'Sell', type: 'StopMarket', quantity: 1, filled: 0, stop_price: 100, limit_price: 0, time_utc: '2026-11-02T12:00:00.000Z' },
    { account: ACCOUNT, instrument: 'MNQ 12-26', order_id: 'f', state: 'Filled', action: 'Buy', type: 'Market', quantity: 1, filled: 1, avg_fill_price: 5, time_utc: '2026-11-02T12:00:00.000Z' },
  ] });
  const b = bridge({ api: { orders } });
  await b.start();
  const r = parse(await b.callTool('trading_get_orders', { status: 'Working' }));
  assert.equal(r.orders.length, 1);
  assert.equal(r.orders[0]['Stop Price'], '100');
  b.stop();
});

test('the panel check reports already mounted, so it raises no false alarm', async () => {
  const b = bridge();
  await b.start();
  assert.equal(parse(await b.callTool('trading_ensure_panel_ready', {})).alreadyMounted, true);
  b.stop();
});

test('levels are kept per symbol', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await b.callTool('data_get_pine_lines');
  await b.callTool('chart_set_symbol', { symbol: 'COMEX:MGC1!' });
  await b.callTool('data_get_pine_lines');
  assert.ok(market.calls.some((c) => c[0] === 'MGC 12-26'));
  b.stop();
});

test('all bar reads share one queue, across symbols', async () => {
  let active = 0; let peak = 0;
  const market = fakeMarket({ getBars: async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 3)); active--; return bars(3); } });
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  await Promise.all([b.callTool('data_get_pine_labels'), b.callTool('data_get_ohlcv', { count: 3 })]);
  await b.callTool('chart_set_symbol', { symbol: 'MGC1!' });
  await Promise.all([b.callTool('data_get_ohlcv', { count: 3 }), b.callTool('data_get_pine_boxes')]);
  assert.equal(peak, 1);
  b.stop();
});

test('an unreachable bridge says what to do, in plain words', async () => {
  const err = Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  const b = createNt8Bridge({ api: fakeApi({ health: async () => { throw err; } }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  assert.match(b.lastProblem, /NinjaTrader isn't running|add-on isn't loaded/);
  b.stop();
});

test('a disconnected account names the fix', async () => {
  const b = createNt8Bridge({ api: fakeApi({ accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Disconnected' }] }) }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  assert.match(b.lastProblem, /Connections menu/);
  b.stop();
});

test('a missing account says to check setup', async () => {
  const b = createNt8Bridge({ api: fakeApi({ accounts: async () => ({ accounts: [] }) }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  assert.match(b.lastProblem, /isn't in NinjaTrader/);
  b.stop();
});

test('a wrong key is named as a key problem', async () => {
  const b = createNt8Bridge({ api: fakeApi({ health: async () => { throw new Error('401 missing or invalid token'); } }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  assert.match(b.lastProblem, /key/);
  b.stop();
});

test('a healthy bridge has no problem', async () => {
  const b = bridge();
  await b.start();
  assert.equal(b.lastProblem, null);
  b.stop();
});

// 2026-11-03 Account Cards: switching accounts must switch the NinjaTrader account read,
// with no restart, so one account's trades never show under another.
test('the account read follows a getter, so switching accounts switches what is read', async () => {
  let current = 'OTHER-ACCOUNT';
  const seen = [];
  const api = fakeApi({
    accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Connected' }, { name: 'OTHER-ACCOUNT', connection: 'Connected' }] }),
    positions: async (a) => { seen.push(a); return { positions: [] }; },
  });
  const b = createNt8Bridge({ api, market: fakeMarket(), getAccount: () => current, heartbeatMs: 0 });
  await b.checkHealth();
  assert.equal(b.tvConnected, true);
  current = 'MISSING';
  await b.checkHealth();
  assert.equal(b.tvConnected, false, 'a missing account is reported, not silently swapped');
  assert.match(b.lastProblem, /linked account isn't in NinjaTrader/);
  assert.equal(b.currentAccount(), 'MISSING');
});

test('a health problem carries a code and the live details for its fix card', async () => {
  const api = fakeApi({ accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'NoConnection' }, { name: 'Sim101', connection: 'Connected' }] }) });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.checkHealth();
  assert.equal(b.lastProblemInfo.code, 'nt8-account-noconnection');
  assert.equal(b.lastProblemInfo.connection, 'NoConnection');
  assert.deepEqual(b.lastProblemInfo.connected, ['Sim101']);
  const down = createNt8Bridge({ api: fakeApi({ health: async () => { throw new Error('fetch failed'); } }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await down.checkHealth();
  assert.equal(down.lastProblemInfo.code, 'nt8-unreachable');
});

test('getBars reads the front contract for a root without moving the virtual chart', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  const before = await b.callTool('chart_get_state', {});
  const got = await b.getBars('MNQ', '15', 100);
  assert.ok(got.length > 0);
  assert.equal(market.calls[market.calls.length - 1][0], 'MNQ 12-26');
  assert.equal(market.calls[market.calls.length - 1][1], '15');
  assert.deepEqual(await b.callTool('chart_get_state', {}), before);
});

test('a position on another instrument moves the app to that instrument and says so', async () => {
  const api = fakeApi({ positions: async () => ({ positions: [{ account: ACCOUNT, instrument: 'MGC 12-26', quantity: 1, avg_price: 3933.5 }] }) });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  const seen = [];
  b.on('instrument-followed', (f) => seen.push(f));
  await b.callTool('trading_get_account', {});
  assert.match(parse(await b.callTool('chart_get_state', {})).symbol, /MGC/);
  assert.equal(b.homeRoot(), 'MGC');
  assert.deepEqual(seen.map((f) => [f.from, f.to, f.why]), [['MNQ', 'MGC', 'position']]);
  await b.callTool('trading_get_account', {});
  assert.equal(seen.length, 1, 'said once, not on every read');
});

test('a working order on another instrument moves the app before it fills', async () => {
  const api = fakeApi({
    positions: async () => ({ positions: [] }),
    orders: async () => ({ orders: [{ account: ACCOUNT, instrument: 'MGC 12-26', order_id: 'w1', state: 'Working', action: 'Buy', type: 'Limit', quantity: 1, filled: 0, limit_price: 3900 }] }),
  });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.callTool('trading_get_account', {});
  assert.equal(b.homeRoot(), 'MGC');
  assert.equal(b.lastFollow.why, 'order');
});

test('the trader can set the instrument for today, and filled old orders do not move it back', async () => {
  const b = createNt8Bridge({ api: fakeApi({ positions: async () => ({ positions: [] }) }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  b.setHome('MGC');
  assert.match(parse(await b.callTool('chart_get_state', {})).symbol, /MGC/);
  await b.callTool('trading_get_account', {});
  assert.equal(b.homeRoot(), 'MGC', 'the filled MNQ order in history does not count');
});

test('Level Watch reads a named instrument without moving the chart', async () => {
  const market = fakeMarket();
  const b = createNt8Bridge({ api: fakeApi(), market, account: ACCOUNT, heartbeatMs: 0 });
  const got = await b.getLevelWatchInput('MGC');
  assert.equal(got.root, 'MGC');
  assert.equal(got.last, 28759);
  assert.ok(Array.isArray(got.m15));
  assert.ok(market.calls.every((c) => c[0] === 'MGC 12-26'), 'every bar read is for MGC');
  assert.match(parse(await b.callTool('chart_get_state', {})).symbol, /MNQ/, 'the chart stays where it was');
});

test('Account Radar reads every account with its balance, and a named account\'s positions', async () => {
  const b = createNt8Bridge({ api: fakeApi({ positions: async (a) => ({ positions: [{ account: a, instrument: 'MNQ 12-26', quantity: 2 }] }) }), market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  const all = await b.listAccountsFull();
  assert.equal(all[0].net_liquidation, 24940);
  const pos = await b.positionsFor('OTHER-1');
  assert.equal(pos[0].account, 'OTHER-1');
  assert.equal(pos[0].quantity, 2);
});

// F2 Task 4: on a forex desk the header carries the true balance (CashValue) as `cash` and the account currency,
// while `balance` stays net liquidation: the drawdown guards, the trade fold and tv-broker-feed's staleness check
// (header balance vs Net Liq, more than $1 apart = stale) all rely on it. A futures header is byte-identical.
test('forex header: cash is the true balance, balance stays equity, currency from the hello', async () => {
  const FX = '1515300855@FTMO-Demo';
  const was = process.env.DESK_MARKET;
  process.env.DESK_MARKET = 'forex';
  try {
    const api = fakeApi({
      accounts: async () => ({ accounts: [{ name: FX, connection: 'Connected', cash_value: 100006.54, net_liquidation: 100004.66, realized_pnl: 6.54, unrealized_pnl: -1.88, currency: 'USD', server_offset_min: 120 }] }),
      positions: async () => ({ positions: [{ account: FX, instrument: 'EURUSD#584893555', quantity: 0.02, side: 'Long', avg_price: 1.10175 }] }),
      orders: async () => ({ orders: [] }),
      executions: async () => ({ executions: [] }),
    });
    const b = createNt8Bridge({ api, market: fakeMarket(), account: FX, heartbeatMs: 0 });
    await b.start();
    const h = parse(await b.callTool('trading_get_account', {})).summary.header;
    assert.deepEqual(h, { accountId: FX, currency: 'USD', balance: '100004.66', equity: '100004.66', profit: '-1.88', cash: '100006.54', serverOffsetMin: 120 }); // F2 Task 6: the broker clock rides along
  } finally {
    if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was;
  }
});

test('futures header is unchanged by F2 (no cash key, USD); X20 adds the cash as flatBalance for the fold', async () => {
  const b = bridge();
  await b.start();
  const h = parse(await b.callTool('trading_get_account', {})).summary.header;
  assert.deepEqual(h, { accountId: ACCOUNT, currency: 'USD', balance: '24940', equity: '24940', profit: '-7.5', flatBalance: '24947.5' });
});

// F2 Task 5: the forex desk builds trades from the deals, so the account read hands them over (forex only).
test('forex account read carries the deals; futures has no deals key', async () => {
  const FX = '1515300855@FTMO-Demo';
  const deal = { account: FX, execution_id: '560160511', order_id: '584880898', position_id: '584880898', instrument: 'EURUSD', side: 'Long', entry: 'In', quantity: 0.1, price: 1.10173, profit: 0, commission: -0.25, swap: 0, fee: 0, time_utc: '2026-11-16T07:34:50.796Z' };
  const was = process.env.DESK_MARKET;
  process.env.DESK_MARKET = 'forex';
  try {
    const api = fakeApi({
      accounts: async () => ({ accounts: [{ name: FX, connection: 'Connected', cash_value: 99999.75, net_liquidation: 99999.25, realized_pnl: -0.25, unrealized_pnl: -0.5, currency: 'USD' }] }),
      positions: async () => ({ positions: [] }), orders: async () => ({ orders: [] }),
      executions: async () => ({ executions: [deal, Object.assign({}, deal, { account: 'other@Srv', execution_id: 'z' })] }),
    });
    const b = createNt8Bridge({ api, market: fakeMarket(), account: FX, heartbeatMs: 0 });
    await b.start();
    const r = parse(await b.callTool('trading_get_account', {}));
    assert.deepEqual(r.deals, [deal], 'only this account\'s deals, as the bridge sent them');
  } finally {
    if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was;
  }
  const b2 = bridge();
  await b2.start();
  assert.equal('deals' in parse(await b2.callTool('trading_get_account', {})), false);
});

// ── MT5 add-on 1.1: the live price and the broker's spec come in on the position row ────────────────────────
test('a 1.1 position row carries the live price and open P&L into the feed row', () => {
  const [row] = feedRows.positions([{ instrument: 'EURUSD#584893555', quantity: 0.02, avg_price: 1.09931, last_price: 1.09975, unrealized: 0.88, contract_size: 100000, tick_size: 0.00001, tick_value: 1, currency: 'USD' }]);
  assert.equal(row['Last Price'], '1.09975');
  assert.equal(row['Unrealized P&L'], '0.88');
  assert.equal(row.Qty, '0.02');
  const [plain] = feedRows.positions([{ instrument: 'MNQ 12-26', quantity: 2, avg_price: 28000 }]);
  assert.equal('Last Price' in plain, false, 'a position with no live price says nothing about one');
});

test('a forex desk learns the broker spec from its position rows; a futures desk never does', () => {
  const mp = require('../market-profile.js');
  const { noteBrokerSpecs } = require('../nt8-tool-adapter.js');
  const was = process.env.DESK_MARKET;
  mp.forgetBrokerSpecs();
  try {
    process.env.DESK_MARKET = 'forex';
    noteBrokerSpecs([{ instrument: 'XAUUSD#99', quantity: 0.1, contract_size: 100, tick_size: 0.01, tick_value: 1, currency: 'USD' }]);
    assert.equal(mp.profile({ DESK_MARKET: 'forex' }).pointValue('XAUUSD'), 100);
    mp.forgetBrokerSpecs();
    process.env.DESK_MARKET = 'futures';
    noteBrokerSpecs([{ instrument: 'XAUUSD#99', quantity: 0.1, contract_size: 100, tick_size: 0.01, tick_value: 1, currency: 'USD' }]);
    assert.equal(mp.brokerSpecFor('XAUUSD'), null);
  } finally {
    mp.forgetBrokerSpecs();
    if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was;
  }
});

test('the orders table says it is complete when the add-on sends its orders (MT5 1.1)', async () => {
  const withFlag = bridge({ api: { accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Connected', cash_value: 1, net_liquidation: 1, realized_pnl: 0, unrealized_pnl: 0, sends_orders: true }] }), orders: async () => ({ orders: [] }) } });
  const r = parse(await withFlag.callTool('trading_get_orders', { status: 'Working' }));
  assert.equal(r.known, true, 'an empty table from a 1.1 add-on means no orders, not unknown');
  const without = bridge({ api: { orders: async () => ({ orders: [] }) } });
  const r0 = parse(await without.callTool('trading_get_orders', { status: 'Working' }));
  assert.equal('known' in r0, false, 'NinjaTrader and add-on 1.0 tables are unchanged');
});

// Live look 2026-11-17: after a bulk close, two pending limit orders Anoop had left in MT5 were labelled
// "Take Profit", so the desk read "no positions + working exits" as a broken read and stopped updating.
// On a forex desk only a position's own SL/TP rows (ids "sl-<ticket>" / "tp-<ticket>") are exits.
test('forex: a pending limit or stop order is an entry, not a take-profit or stop-loss; a position\'s own SL/TP still are', () => {
  const was = process.env.DESK_MARKET;
  process.env.DESK_MARKET = 'forex';
  try {
    const rows = feedRows.orders([
      { instrument: 'XAUUSD', order_id: '585804630', state: 'Working', action: 'SellShort', type: 'Limit', quantity: 1, limit_price: 3879.36 },
      { instrument: 'XAUUSD', order_id: '585804700', state: 'Working', action: 'Buy', type: 'StopMarket', quantity: 1, stop_price: 3890 },
      { instrument: 'XAUUSD#585812572', order_id: 'tp-585812572', state: 'Working', action: 'Sell', type: 'Limit', quantity: 1, limit_price: 3890 },
      { instrument: 'XAUUSD#585812572', order_id: 'sl-585812572', state: 'Working', action: 'Sell', type: 'StopMarket', quantity: 1, stop_price: 3870 },
    ], []);
    assert.deepEqual(rows.map((r) => r.Type), ['Limit entry', 'Stop entry', 'Take Profit', 'Stop Loss']);
  } finally {
    if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was;
  }
});

test('futures: order types read exactly as before', () => {
  const rows = feedRows.orders([
    { instrument: 'MNQ 12-26', order_id: 'a', state: 'Working', action: 'Sell', type: 'Limit', quantity: 1, limit_price: 1 },
    { instrument: 'MNQ 12-26', order_id: 'b', state: 'Working', action: 'Sell', type: 'StopMarket', quantity: 1, stop_price: 1 },
  ], []);
  assert.deepEqual(rows.map((r) => r.Type), ['Take Profit', 'Stop Loss']);
});
