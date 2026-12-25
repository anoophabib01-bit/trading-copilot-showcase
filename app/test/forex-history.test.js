// node --test test/forex-history.test.js
// Live look 2026-11-17: a forex desk showed only today. Yesterday's 25 MetaTrader trades were in the cloud and on no
// screen, so Week, the journal, the patterns and the balance check started from nothing. A forex card now holds
// every closed trade the cloud has for its own MetaTrader account.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../forex-history');

const ACCT = '1515300855@FTMO-Demo';
const deal = (o) => Object.assign({ account: ACCT, instrument: 'EURUSD', side: 'Long', entry: 'In', quantity: 0.02, price: 1.1, profit: 0, commission: -0.05, swap: 0, fee: 0 }, o);
// FTMO's server is UTC+2: its day ends at 22:00 UTC.
const OFFSET = 120;
const trip = (pos, day, hh, profit) => [
  deal({ execution_id: pos + 'a', position_id: pos, time_utc: `${day}T${hh}:00:00.000Z` }),
  deal({ execution_id: pos + 'b', position_id: pos, entry: 'Out', side: 'Short', price: 1.1005, profit, time_utc: `${day}T${hh}:10:00.000Z` }),
];

test('past days only, each trade on its broker day, in the stored row shape', () => {
  const ex = [...trip('p1', '2026-11-16', '08', 1), ...trip('p2', '2026-11-16', '21', -2), ...trip('p3', '2026-11-16', '22', 3), ...trip('p4', '2026-11-17', '06', 4)];
  const days = H.pastDayRows(ex, ACCT, OFFSET, Date.parse('2026-11-17T07:00:00Z'));
  // p3 closed at 22:10 UTC = 00:10 server time on the 17th: it is today's trade, and today belongs to the live feed.
  assert.deepEqual(Object.keys(days), ['2026-11-16']);
  assert.deepEqual(days['2026-11-16'].map((r) => r.positionId), ['p1', 'p2']);
  const r = days['2026-11-16'][0];
  assert.deepEqual({ size: r.size, symbol: r.symbol, side: r.side, pnl: r.pnl, ep: r.ep, xp: r.xp, hold: r.hold, pnlBasis: r.pnlBasis, source: r.source },
    { size: 0.02, symbol: 'EURUSD', side: 'LONG', pnl: 0.9, ep: 1.1, xp: 1.1005, hold: 600, pnlBasis: 'net', source: 'mt5-deals' });
  assert.equal(r.t, Date.parse('2026-11-16T08:00:00Z'));
  assert.equal(r.x, Date.parse('2026-11-16T08:10:00Z'));
});

test('another account\'s deals and an open position are left out', () => {
  const ex = [...trip('p1', '2026-11-16', '08', 1).map((d) => Object.assign({}, d, { account: '999@Other' })),
    deal({ execution_id: 'o1', position_id: 'p9', time_utc: '2026-11-16T09:00:00.000Z' })];
  assert.deepEqual(H.pastDayRows(ex, ACCT, OFFSET, Date.parse('2026-11-17T07:00:00Z')), {});
});

test('until the broker clock is known nothing is filed (a wrong day would be worse than a late one)', () => {
  assert.deepEqual(H.pastDayRows(trip('p1', '2026-11-16', '08', 1), ACCT, null, Date.parse('2026-11-17T07:00:00Z')), {});
});

test('mergeDay adds only the trades a day does not hold, and grades the whole day', () => {
  const days = H.pastDayRows([...trip('p1', '2026-11-16', '08', -1), ...trip('p2', '2026-11-16', '08', 2)], ACCT, OFFSET, Date.parse('2026-11-17T07:00:00Z'));
  const first = H.mergeDay([], days['2026-11-16'], { sizeCapCsv: 3 });
  assert.equal(first.added, 2);
  assert.ok(first.rows.every((r) => typeof r.g === 'string' && Array.isArray(r.flags)));
  assert.deepEqual(first.rows.map((r) => r.positionId).sort(), ['p1', 'p2']);
  // Run again (the fill runs every minute): nothing new, the stored rows untouched.
  const again = H.mergeDay(first.rows, days['2026-11-16'], { sizeCapCsv: 3 });
  assert.equal(again.added, 0);
  assert.equal(again.rows, first.rows);
});

test('mergeDay keeps what a stored row already knows', () => {
  const days = H.pastDayRows([...trip('p1', '2026-11-16', '08', -1), ...trip('p2', '2026-11-16', '09', 2)], ACCT, OFFSET, Date.parse('2026-11-17T07:00:00Z'));
  const stored = [Object.assign({}, days['2026-11-16'][0], { g: 'A', flags: [], stopWorked: false, mae: -3 })];
  const r = H.mergeDay(stored, days['2026-11-16'], { sizeCapCsv: 3 });
  assert.equal(r.added, 1);
  const p1 = r.rows.find((x) => x.positionId === 'p1');
  assert.equal(p1.mae, -3);
  assert.ok(p1.flags.includes('no-stop'));
});

// Live look 2026-11-17: each forex close was rebuilt by the futures fold-to-walk join with its prices removed, so the
// day record refused it, the receipt and the session log had no prices, and a self-heal rewrote the day afterwards.
test('a forex close skips the futures fold-to-walk join (its deal record is already complete)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const joined = marketProfile\.profile\(\)\.market === 'forex'\s*\n\s*\? \{ records: newTrades, merged: \[\], unmatchedWalk: \[\] \}\s*\n\s*: tradeRecordJoin\.joinFoldToWalk\(newTrades, walkClosedSafe\);/);
  // and what it keeps is writable as it stands
  const D = require('../deal-trades');
  const r = D.dealTrades([
    { execution_id: 'a', position_id: 'p', instrument: 'XAUUSD', side: 'Long', entry: 'In', quantity: 1, price: 3875.88, profit: 0, commission: -2.71, time_utc: '2026-11-17T07:04:51.313Z' },
    { execution_id: 'b', position_id: 'p', instrument: 'XAUUSD', side: 'Short', entry: 'Out', quantity: 1, price: 3876.51, profit: 63, commission: -2.71, time_utc: '2026-11-17T07:26:15.732Z' },
  ]);
  assert.ok(require('../tv-broker-feed').isWritableFoldedTrade(D.toFeedRecord(r.closed[0])));
});
