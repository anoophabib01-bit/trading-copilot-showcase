// node --test test/forex-screen.test.js
// Forex desk F2 Task 8: what Anoop saw on the local forex desk (2026-11-16, his screenshot of the FTMO day replay):
//   1. Today $0 / "No closed trade yet": every day-record write failed with "unknown contract symbol for risk
//      pricing: EURUSD" (the futures contract table). Forex money is the deals'; a missing pip value never blocks it.
//   2. "Pattern 6 ... you already traded EURUSD#584882783, EURUSD#584883013 ...": every MT5 ticket was an instrument.
//   3. Header "EURUSD#584893555": the chart followed each ticket instead of the symbol.
//   4. "no stop on the account": MT5 add-on 1.0 sends no orders, so a stop is unknown, never absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const body = (sig) => { const a = SRC.indexOf(sig); return SRC.slice(a, SRC.indexOf('\n}', a) + 2); };
function asForex(fn) {
  const was = process.env.DESK_MARKET;
  process.env.DESK_MARKET = 'forex';
  return Promise.resolve().then(fn).finally(() => { if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was; });
}

test('1. forex contract specs come from the forex profile; the day record never needs one', () => {
  const spec = body('function contractSpecFor(symbol) {');
  assert.match(spec, /if \(marketProfile\.profile\(\)\.market === 'forex'\) \{/);
  assert.match(spec, /const pv = marketProfile\.profile\(\)\.pointValue\(symbol\);/);
  const write = body('function writeLiveTradeToDayRecord(record) {');
  assert.match(write, /const fxRow = marketProfile\.profile\(\)\.market === 'forex';/);
  assert.match(write, /commissionPerContractPerSide: fxRow \? null : commissionPerSide\(/);
  assert.match(write, /pointValue: fxRow \? marketProfile\.profile\(\)\.pointValue\(record\.symbol \|\| record\.Symbol \|\| ''\) : requireContractSpec\(/);
});

test('2. Pattern 6 compares forex symbols, not tickets', () => {
  assert.match(SRC, /const instrumentOf = \(s\) => \(marketProfile\.profile\(\)\.market === 'forex' \? marketProfile\.profile\(\)\.rootOf\(s\) : s\);/);
  assert.match(SRC, /const traded = Object\.keys\(tradedSet\)\.map\(instrumentOf\)\.filter\(function \(k, i, all\) \{ return all\.indexOf\(k\) === i && !chartInstrument\.sameInstrument\(k, instrumentOf\(change\.to\)\); \}\);/);
});

test('3. the chart follows a forex position by its symbol, not its ticket', async () => {
  const { createNt8Bridge } = require('../nt8-tool-adapter.js');
  const FX = '1515300855@FTMO-Demo';
  await asForex(async () => {
    const api = {
      health: async () => ({ ok: true }),
      accounts: async () => ({ accounts: [{ name: FX, connection: 'Connected', cash_value: 100006.54, net_liquidation: 100004.66, realized_pnl: 6.54, unrealized_pnl: -1.88 }] }),
      positions: async () => ({ positions: [{ account: FX, instrument: 'EURUSD#584893555', quantity: 0.02, avg_price: 1.10175 }] }),
      orders: async () => ({ orders: [] }), executions: async () => ({ executions: [] }),
    };
    const market = { frontContract: async (r) => ({ contract: r }), getBars: async () => [], getQuote: async () => ({}) };
    const b = createNt8Bridge({ api, market, account: FX, heartbeatMs: 0 });
    await b.start();
    await b.callTool('trading_get_account', {});
    const st = JSON.parse((await b.callTool('chart_get_state', {})).content[0].text);
    assert.equal(st.symbol, 'EURUSD');
  });
});

test('4. forex: the stop is unknown until the add-on has sent an order row, never "no stop"', () => {
  const fn = body('async function observeProtection(rows) {');
  assert.match(fn, /if \(Array\.isArray\(orders\) && orders\.length\) forexOrderRowSeen = true;/);
  assert.match(fn, /orders = protectionWatchModule\.ordersKnown\(marketProfile\.profile\(\)\.market, forexOrderRowSeen, orders\);/);
  const { ordersKnown } = require('../protection-watch');
  assert.equal(ordersKnown('forex', false, []), null, 'add-on 1.0 sends no orders: unknown, never absent');
  assert.equal(ordersKnown('forex', true, []).length, 0, 'add-on 1.1 does send them: an empty table means no stop');
  const pw = require('../protection-watch').createProtectionWatch({ graceMs: 0 });
  const ev = pw.observe(1000, [{ Symbol: 'EURUSD#1', Side: 'Buy', Qty: '0.02' }], null);
  assert.deepEqual(ev, [], 'no "no-stop" warning when orders are unknown');
  assert.equal(pw.state(2000).positions[0].hasStop, null);
  const rail = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'rail-state.js'), 'utf8');
  assert.match(rail, /else if \(c\.hasStop == null && c\.stopUnknownText\) warn\.push\(c\.stopUnknownText\);/);
  // 1.1 does send stops, so the unknown line must not tell the trader the add-on cannot
  const railJsx = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-rail.jsx'), 'utf8');
  assert.ok(!/does not send stops yet/.test(railJsx), 'the add-on does send stops from 1.1');
});

// Found on the forex desk, true on both markets: with no price, the cloud quote says
// {"success":false,"error":"no price from the Connector in the last 10 minutes"}, and the old pattern
// /last["\s:]+([0-9.,]+)/ read "last 10" as a price of 10 (the header showed EURUSD 10.00).
test('5. a failed quote is no price, never the "10" in "last 10 minutes"', () => {
  const fn = body('async function tvGetQuote() {');
  assert.match(fn, /const parsed = \(\(\) => \{ try \{ return JSON\.parse\(raw\); \} catch \(e\) \{ return null; \} \}\)\(\);/);
  assert.match(fn, /if \(parsed && parsed\.success === false\) return null;/);
  assert.match(fn, /if \(parsed && Number\.isFinite\(Number\(parsed\.last\)\)\) return Number\(parsed\.last\);/);
});

// Forex check day 1 (2026-11-16), the screen checks: Today read 13 trades / $3 (truth 17 / $6.59), every trade was
// labelled MGC, the FTMO floor read 90,003 and every hold was 0 s.
test('6. two forex positions with identical stamps and size stay two rows; the same position merges', () => {
  const tv = require('../tv-broker-feed');
  const a = { t: 1000, x: 2000, size: 0.05, side: 'SHORT', ep: 1.1022, xp: 1.1019, pnl: 0.99, positionId: '584885428' };
  const b = Object.assign({}, a, { pnl: 0.99, positionId: '584885437' });
  assert.equal(tv.mergeTradeRow([a], b, {}).rows.length, 2, 'different MT5 positions never merge');
  assert.equal(tv.mergeTradeRow([a], Object.assign({}, a), {}).rows.length, 1, 'the same position merges');
  const fut = { t: 1000, x: 2000, size: 1, side: 'LONG', ep: 100, xp: 101, pnl: 2 };
  assert.equal(tv.mergeTradeRow([fut], Object.assign({}, fut), {}).rows.length, 1, 'futures rows: identity unchanged');
  const w = body('function writeLiveTradeToDayRecord(record) {');
  assert.match(w, /\.\.\.\(record\.positionId != null \? \{ positionId: String\(record\.positionId\) \} : \{\}\),/);
  assert.match(w, /const fp = r => \(r\.positionId != null \? 'pos:' \+ r\.positionId : r\.t \+ '\|' \+ r\.x \+ '\|' \+ r\.size\);/);
});

test('7. a forex trade row is labelled by its symbol, never guessed from its price', async () => {
  const tr = require('../trade-row');
  assert.equal(tr.instrumentOf({ symbol: 'MNQZ6' }), 'MNQ', 'futures unchanged');
  assert.equal(tr.instrumentOf({ ep: 2650 }), 'MGC', 'futures price guess unchanged');
  await asForex(() => {
    assert.equal(tr.instrumentOf({ symbol: 'EURUSD', ep: 1.10173 }), 'EURUSD');
    assert.equal(tr.instrumentOf({ symbol: 'EURUSD#584893555' }), 'EURUSD');
    assert.equal(tr.instrumentOf({ ep: 1.10173 }), null, 'no symbol: unknown, never a futures guess');
  });
});

test('8. the end-of-day trailing floor ignores today until the day closes', () => {
  const os = require('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-fxfloor-'));
  fs.mkdirSync(path.join(d, 'accounts', 'ftmo'), { recursive: true });
  // "today" is the trading day (18:00 New York roll), the key pp-state files it under, not the IST calendar date.
  const today = require('../core/day-rollup').tradingDayKey(Date.now());
  fs.writeFileSync(path.join(d, 'accounts', 'ftmo', 'balance_ledger.json'), JSON.stringify({ [today]: { net: 3 } }));
  const { buildPpState } = require('../pp-state');
  const st = buildPpState(d, { acctSlots: [{ id: 'ftmo', name: 'FTMO 100K', size: '100K', stage: 'EVAL', brokerAccount: 'x@y' }], activeSlotId: 'ftmo', firmPackId: 'ftmo-1step-100k' }, { brokerBalance: 100003, rules: {}, mode: 'eval' });
  assert.equal(st.accounts[0].floor, 90000, 'today (still open) does not trail the floor');
});

test('9. a forex feed record carries its exit time, so the hold is measured', () => {
  const D = require('../deal-trades');
  const r = D.dealTrades([
    { execution_id: 'h1', position_id: 'p', instrument: 'EURUSD', side: 'Long', entry: 'In', quantity: 0.02, price: 1.1, profit: 0, commission: -0.05, time_utc: '2026-11-16T08:00:00.000Z' },
    { execution_id: 'h2', position_id: 'p', instrument: 'EURUSD', side: 'Short', entry: 'Out', quantity: 0.02, price: 1.1001, profit: 0.2, commission: -0.05, time_utc: '2026-11-16T08:01:30.000Z' },
  ]);
  const rec = D.toFeedRecord(r.closed[0]);
  assert.equal(rec.exitAt, Date.parse('2026-11-16T08:01:30.000Z'));
  assert.equal(rec.exitAt - rec.entryAt, 90000);
});

// Live forex desk (2026-11-16): Today read 19 trades / -$56 against the broker's 22 / -$51.25. After grading, the
// writer rebuilt each row and looked its fields up WITHOUT the positionId, so every forex row lost its source,
// pnlBasis 'net' (commission then charged twice) and positionId (three equal 0.05 shorts then merged).
test('10. a forex row keeps its positionId, source and net basis through grading', () => {
  const w = body('function writeLiveTradeToDayRecord(record) {');
  assert.match(w, /entryMs: r\.t, exitMs: r\.x, entryMin: null, holdSec: r\.hold, size: r\.size, pnl: r\.pnl,\s*\.\.\.\(r\.positionId != null \? \{ positionId: r\.positionId \} : \{\}\),/);
  assert.match(w, /const base = mergedMap\.get\(fp\(\{ t: g\.entryMs, x: g\.exitMs, size: g\.size, positionId: g\.positionId \}\)\) \|\| \{\};/);
  assert.match(w, /\.\.\.\(base\.positionId != null \? \{ positionId: base\.positionId \} : \{\}\),\s*t: g\.entryMs, x: g\.exitMs,/);
});

// Live forex desk (2026-11-16): Today read -51 for a -51.25 day, and a $0.99 trade would read $1 — pp-state rounds
// money to whole dollars. Forex keeps cents; futures keeps whole dollars (its screens unchanged).
test('11. forex screen money keeps its cents; futures stays whole dollars', async () => {
  const os = require('node:os');
  const mk = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-fxcents-'));
    fs.mkdirSync(path.join(d, 'accounts', 'ftmo'), { recursive: true });
    const today = require('../core/day-rollup').tradingDayKey(Date.now()); // the trading day, as pp-state reads it
    fs.writeFileSync(path.join(d, 'accounts', 'ftmo', 'gr_history.json'), JSON.stringify([{ date: today, pnl: 6.59, peak: 8.2, worst: -1.76, trades: 17 }]));
    return d;
  };
  const cfg = { acctSlots: [{ id: 'ftmo', name: 'FTMO 100K', size: '100K', stage: 'EVAL', brokerAccount: 'x@y' }], activeSlotId: 'ftmo' };
  const { buildPpState } = require('../pp-state');
  assert.equal(buildPpState(mk(), cfg, { rules: {}, mode: 'eval' }).today.pnl, 7, 'futures: whole dollars as before');
  await asForex(() => assert.equal(buildPpState(mk(), cfg, { rules: {}, mode: 'eval' }).today.pnl, 6.59));
});

test('12. an auto-added forex account card is named after the platform, not NinjaTrader', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'nt-sync.js'), 'utf8');
  // 2026-11-21: the label (a prop firm, else an MT5 server's broker) comes first, the platform name after it.
  assert.match(src, /\(labelOf\(a\.name\) \|\| require\('\.\/size-words'\)\.platformName\(\)\)/);
});

test('13. F3 live smoke test: a forex desk never reports "the broker shows 0 trades" from the MT5 order rows', () => {
  // 2026-11-17: Jessi told the trader "the app shows 11 trades, the broker panel shows 0 ... the app record is wrong".
  // The order walk reads MT5's pending/SL/TP rows, which hold no filled round trips, so it always "walks" 0 trades.
  // On a forex desk the trades ARE the broker's deals, so the walk is not evidence: count and size checks skip; the
  // day's money is still checked against MT5's own realized figure.
  assert.match(SRC, /tvBrokerLastWalkClosed = \(closedRoundTripsToday === null \|\| marketProfile\.profile\(\)\.market === 'forex'\) \? null : walk\.closed;/);
  const v = require('../broker-verify').verifyDay({ appRows: [{ pnl: 5, size: 0.02, pnlBasis: 'net' }], walkClosed: null, brokerRealized: 5, openSize: 0 });
  assert.equal(v.verdict, 'verified');
  assert.deepEqual(v.checks.filter((c) => c.status === 'fail'), []);
});
