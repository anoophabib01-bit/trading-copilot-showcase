// node --test test/fold-balance-lag.test.js
// T2 (found 2026-11-23 by parity replay): the order walk saw the close (+260 s) one poll BEFORE the broker balance moved
// (+261 s). The fold booked the round trip at balance - baseline = $0 and moved the baseline to the stale balance, so
// the real -63.54 that arrived next was never attributed; the server's phantom self-repair then deleted the $0 trade.
// The day lost the trade: count 0, P&L 0, no day record, while the broker said -63.54.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fold, freshState } = require('../tv-broker-feed.js');

function lagSession() {
  let s = freshState();
  s = fold(s, { balance: 50000, isFlat: true, openSize: 0, closedRoundTrips: 0, nowMs: 1000 });   // flat baseline
  s = fold(s, { balance: 50000, isFlat: false, openSize: 3, closedRoundTrips: 0, nowMs: 11000 }); // long 3
  // The order walk has the close, but the positions read is suspect (G28: empty table, open P&L still showing), so the
  // desk does not believe flat yet, and the balance has not moved.
  s = fold(s, { balance: 50000, isFlat: false, openSize: 3, closedRoundTrips: 1, nowMs: 21000, hasNewFill: true });
  return s;
}

test('a close seen before the balance moves books no $0 trade', () => {
  const s = lagSession();
  assert.equal(s.trades.filter((t) => Number(t.pnl) === 0).length, 0);
});

test('the balance that arrives on the next poll is booked as that trade', () => {
  let s = lagSession();
  s = fold(s, { balance: 49936.46, isFlat: true, openSize: 0, closedRoundTrips: 1, nowMs: 31000 });
  assert.equal(s.tradeCount, 1);
  assert.equal(Math.round(s.dayPnl * 100) / 100, -63.54);
  assert.equal(Math.round(s.trades[0].pnl * 100) / 100, -63.54);
});

test('the same close is booked once, not again on later polls', () => {
  let s = lagSession();
  s = fold(s, { balance: 49936.46, isFlat: true, openSize: 0, closedRoundTrips: 1, nowMs: 31000 });
  s = fold(s, { balance: 49936.46, isFlat: true, openSize: 0, closedRoundTrips: 1, nowMs: 41000 });
  assert.equal(s.tradeCount, 1);
});
