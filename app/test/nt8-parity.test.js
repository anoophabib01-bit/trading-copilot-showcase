'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { rootSymbol, compareFeeds, freshTracker, confirmDifferences, realizedDayPnl, tvViewFresh } = require('../nt8-parity.js');

const nt8 = (over = {}) => ({
  trusted: true,
  balance: 25100,
  realizedPnl: 100,
  positions: [{ instrument: 'MNQ 12-26', qty: 2, avgPrice: 100 }],
  executions: [],
  ...over,
});
const tv = (over = {}) => ({
  positions: [{ symbol: 'CME_MINI:MNQZ2026', side: 'buy', qty: 2 }],
  dayPnl: 100,
  balance: 25100,
  tradeCount: 0,
  fillIds: null,
  ...over,
});
const fields = (diffs) => diffs.map((d) => d.field);
const exec = (id, side, quantity) => ({ executionId: id, instrument: 'MNQ 12-26', side, quantity });

test('rootSymbol maps every naming to MNQ', () => {
  for (const s of ['MNQ 12-26', 'MNQZ2026', 'MNQZ6', 'MNQ1!', 'CME_MINI:MNQ1!']) assert.equal(rootSymbol(s), 'MNQ');
  assert.equal(rootSymbol('MGC 12-26'), 'MGC');
  assert.equal(rootSymbol('COMEX:MGCZ2026'), 'MGC');
});

test('matching feeds give no differences', () => {
  assert.deepEqual(compareFeeds(nt8(), tv()), []);
});

test('opposite side is a position difference', () => {
  const d = compareFeeds(nt8(), tv({ positions: [{ symbol: 'MNQ1!', side: 'sell', qty: 2 }] }));
  assert.deepEqual(fields(d), ['position']);
  assert.deepEqual([d[0].nt8, d[0].tv], [2, -2]);
});

test('different size is a position difference', () => {
  assert.deepEqual(fields(compareFeeds(nt8(), tv({ positions: [{ symbol: 'MNQ1!', side: 'long', qty: 1 }] }))), ['position']);
});

test('one side flat is a position difference', () => {
  assert.deepEqual(fields(compareFeeds(nt8({ positions: [] }), tv())), ['position']);
});

test('P&L is compared exactly, with no tolerance', () => {
  assert.deepEqual(fields(compareFeeds(nt8({ realizedPnl: -264.1 }), tv({ dayPnl: -264.6 }))), ['dayPnl']);
});

test('floating point noise is not a P&L difference', () => {
  assert.deepEqual(compareFeeds(nt8({ balance: 49242.600000001, realizedPnl: 0.1 + 0.2 }), tv({ balance: 49242.6, dayPnl: 0.3 })), []);
});

test('a null reading on the TradingView side is skipped', () => {
  assert.deepEqual(compareFeeds(nt8(), tv({ dayPnl: null, balance: null })), []);
});

test('trade count is returns to flat in the executions', () => {
  const executions = [exec('1', 'Long', 1), exec('2', 'Short', 1), exec('3', 'Short', 2), exec('4', 'Long', 1), exec('5', 'Long', 1)];
  assert.deepEqual(compareFeeds(nt8({ executions }), tv({ tradeCount: 2 })), []);
  assert.deepEqual(fields(compareFeeds(nt8({ executions }), tv({ tradeCount: 3 }))), ['tradeCount']);
});

test('fills are only compared when TradingView supplies ids', () => {
  const executions = [exec('1', 'Long', 1), exec('2', 'Short', 1)];
  assert.deepEqual(compareFeeds(nt8({ executions }), tv({ tradeCount: 1, fillIds: null })), []);
  assert.deepEqual(fields(compareFeeds(nt8({ executions }), tv({ tradeCount: 1, fillIds: ['1'] }))), ['fill']);
});

test('an untrusted NT8 state gives one feed-untrusted row, not field differences', () => {
  assert.deepEqual(fields(compareFeeds(nt8({ trusted: false, balance: 1 }), tv())), ['feed-untrusted']);
});

test('a one-tick difference is not confirmed', () => {
  const r = confirmDifferences(freshTracker(), [{ field: 'position', nt8: 2, tv: 0 }], 2);
  assert.deepEqual(r.confirmed, []);
});

test('a difference that clears after one tick is never confirmed', () => {
  let r = confirmDifferences(freshTracker(), [{ field: 'position', nt8: 2, tv: 0 }], 2);
  r = confirmDifferences(r.tracker, [], 2);
  r = confirmDifferences(r.tracker, [{ field: 'position', nt8: 2, tv: 0 }], 2);
  assert.deepEqual(r.confirmed, []);
});

test('a difference lasting two ticks is confirmed once, not every tick', () => {
  const d = [{ field: 'position', nt8: 2, tv: 0 }];
  let r = confirmDifferences(freshTracker(), d, 2);
  r = confirmDifferences(r.tracker, d, 2);
  assert.equal(r.confirmed.length, 1);
  r = confirmDifferences(r.tracker, d, 2);
  assert.equal(r.confirmed.length, 0);
});

test('a changed value counts as a new difference', () => {
  let r = confirmDifferences(freshTracker(), [{ field: 'dayPnl', nt8: 1, tv: 0 }], 2);
  r = confirmDifferences(r.tracker, [{ field: 'dayPnl', nt8: 1, tv: 0 }], 2);
  r = confirmDifferences(r.tracker, [{ field: 'dayPnl', nt8: 2, tv: 0 }], 2);
  assert.equal(r.confirmed.length, 0);
  r = confirmDifferences(r.tracker, [{ field: 'dayPnl', nt8: 2, tv: 0 }], 2);
  assert.equal(r.confirmed.length, 1);
});

test('a short rendered with a negative quantity matches an NT8 short', () => {
  const positions = [{ instrument: 'MNQ 12-26', qty: -12, avgPrice: 100 }];
  assert.deepEqual(compareFeeds(nt8({ positions }), tv({ positions: [{ symbol: 'MNQ1!', side: 'sell', qty: -12 }] })), []);
});

test('an unreadable side is reported, never guessed as a short', () => {
  assert.deepEqual(fields(compareFeeds(nt8(), tv({ positions: [{ symbol: 'MNQ1!', side: '', qty: 2 }] }))), ['tv-unreadable']);
});

test('realizedDayPnl takes realized from the broker figure, never total', () => {
  assert.equal(realizedDayPnl({ source: 'broker', value: 150, realized: 100 }), 100);
  assert.equal(realizedDayPnl({ source: 'broker', value: 150, realized: null }), null);
  assert.equal(realizedDayPnl({ source: 'fold', value: 80, realized: null }), 80);
});

test('tvViewFresh rejects a capture older than two polls', () => {
  assert.equal(tvViewFresh(1000, 21000, 10000), true);
  assert.equal(tvViewFresh(1000, 21001, 10000), false);
  assert.equal(tvViewFresh(0, 1000, 10000), false);
});

test('one order reversing through zero closes one trade and opens the next', () => {
  // The real Sim101 shape from 2026-11-02: long 1, then a single Short 2 execution, then Long 1.
  const executions = [exec('1', 'Long', 1), exec('2', 'Short', 2), exec('3', 'Long', 1)];
  assert.deepEqual(compareFeeds(nt8({ executions, positions: [] }), tv({ positions: [], tradeCount: 2 })), []);
});

test('balance is not compared while a position is open', () => {
  const open = [{ instrument: 'MNQ 12-26', qty: -3, avgPrice: 100 }];
  const d = compareFeeds(nt8({ positions: open, balance: 24987.5 }), tv({ positions: [{ symbol: 'MNQ1!', side: 'sell', qty: 3 }], balance: 24980.5 }));
  assert.deepEqual(d, []);
});

test('balance is not compared while TradingView still shows a position', () => {
  const d = compareFeeds(nt8({ positions: [], balance: 24947.5 }), tv({ positions: [{ symbol: 'MNQ1!', side: 'sell', qty: 3 }], balance: 24940 }));
  assert.deepEqual(fields(d), ['position']);
});

test('balance is compared when both sides are flat', () => {
  const d = compareFeeds(nt8({ positions: [], balance: 24947.5 }), tv({ positions: [], balance: 24940 }));
  assert.deepEqual(fields(d), ['balance']);
});
