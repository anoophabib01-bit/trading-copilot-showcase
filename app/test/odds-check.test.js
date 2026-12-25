'use strict';
/* ── odds-check.test.js (2026-10-28) ───────────────────────────────────────
 * Item 4 (Odds/Risk/Sizing). Pins the Monte-Carlo replay: target-first /
 * stop-first / neither, the conservative same-bar rule, determinism, and the
 * not-enough-history + breach facts. Offline, no clock/network.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const O = require('../odds-check');

// Long: entry 100, stop 90, target 120. entryBarIndex 0.
const up =   [{ h: 101, l: 99, c: 100 }, { h: 105, l: 102, c: 104 }, { h: 110, l: 107, c: 109 }, { h: 125, l: 115, c: 122 }];
const down = [{ h: 101, l: 99, c: 100 }, { h: 98, l: 90, c: 92 }];
const chop = [{ h: 101, l: 99, c: 100 }, { h: 105, l: 98, c: 101 }, { h: 103, l: 99, c: 100 }];

const LONG = { entryPrice: 100, stopPrice: 90, targetPrice: 120, side: 'buy', entryBarIndex: 0 };

test('walkSession: uptrend → target, downtrend → stop, chop → neither', () => {
  assert.equal(O.walkSession(up, 0, 100, 90, 120, 'buy'), 'target');
  assert.equal(O.walkSession(down, 0, 100, 90, 120, 'buy'), 'stop');
  assert.equal(O.walkSession(chop, 0, 100, 90, 120, 'buy'), 'neither');
});

test('walkSession: sell side inverts stop and target', () => {
  // sell: stop 110 (above), target 80 (below).
  const sellDown = [{ h: 101, l: 99, c: 100 }, { h: 98, l: 90, c: 92 }, { h: 85, l: 78, c: 80 }];
  const sellUp = [{ h: 101, l: 99, c: 100 }, { h: 112, l: 105, c: 110 }];
  assert.equal(O.walkSession(sellDown, 0, 100, 110, 80, 'sell'), 'target');
  assert.equal(O.walkSession(sellUp, 0, 100, 110, 80, 'sell'), 'stop');
});

test('a bar that touches both stop and target counts as the stop (conservative)', () => {
  const both = [{ h: 101, l: 99, c: 100 }, { h: 125, l: 85, c: 100 }]; // high>=120, low<=90
  assert.equal(O.walkSession(both, 0, 100, 90, 120, 'buy'), 'stop');
});

test('entry offset shifts the session so the entry-slot close becomes the entry price', () => {
  // entryBarIndex 1 (entry at bar1 close 101); entry price 100 → offset -1.
  const s = [{ h: 101, l: 99, c: 100 }, { h: 102, l: 100, c: 101 }, { h: 125, l: 115, c: 122 }];
  assert.equal(O.walkSession(s, 1, 100, 90, 120, 'buy'), 'target'); // 125-1=124 >= 120
});

test('all-target pool gives pTarget = 1', () => {
  const pool = Array.from({ length: 20 }, () => up);
  const r = O.runOddsCheck({ sessions: pool, numSims: 500, seed: 7, ...LONG });
  assert.equal(r.ok, true);
  assert.equal(r.notEnoughHistory, false);
  assert.equal(r.pTarget, 1);
  assert.equal(r.pStop, 0);
  assert.equal(r.pNeither, 0);
});

test('below minSessions → not enough history', () => {
  const r = O.runOddsCheck({ sessions: [up, down], minSessions: 20, numSims: 100, ...LONG });
  assert.equal(r.notEnoughHistory, true);
  assert.match(r.reason, /not enough history/);
  assert.equal(r.pTarget, null);
});

test('deterministic: same seed gives the same replay', () => {
  const pool = [up, down, chop, up, down, chop, up, down, chop, up, down, chop, up, down, chop, up, down, chop, up, down, chop];
  const a = O.runOddsCheck({ sessions: pool, numSims: 2000, seed: 19, ...LONG });
  const b = O.runOddsCheck({ sessions: pool, numSims: 2000, seed: 19, ...LONG });
  assert.deepEqual([a.targetFirst, a.stopFirst, a.neither], [b.targetFirst, b.stopFirst, b.neither]);
  assert.equal(a.targetFirst + a.stopFirst + a.neither, 2000);
});

test('breach facts: stop cost vs the two buffers', () => {
  const pool = Array.from({ length: 20 }, () => down);
  const r = O.runOddsCheck({ sessions: pool, numSims: 100, seed: 3, ...LONG, stopCostUsd: 500, dailyStopRemaining: 100, cushionRemaining: 1000 });
  assert.equal(r.stopCostUsd, 500);
  assert.equal(r.wouldBreachDailyStop, true);   // 500 > 100
  assert.equal(r.wouldBreachFloor, false);      // 500 <= 1000
  assert.equal(r.pStop, 1);
});

test('breach flags are null when a buffer is missing', () => {
  const pool = Array.from({ length: 20 }, () => up);
  const r = O.runOddsCheck({ sessions: pool, numSims: 100, seed: 3, ...LONG, stopCostUsd: 500 });
  assert.equal(r.wouldBreachDailyStop, null);
  assert.equal(r.wouldBreachFloor, null);
});

test('cmeSessionDate: 18:00 ET open starts the NEXT trade date', () => {
  // EST (−300). 17:00 ET = 22:00 UTC; 18:00 ET = 23:00 UTC.
  const before = Date.UTC(2026, 0, 5, 22, 0);  // 17:00 EST Mon
  const after = Date.UTC(2026, 0, 5, 23, 0);   // 18:00 EST Mon
  assert.equal(O.cmeSessionDate(before, -300), '2026-01-05');
  assert.equal(O.cmeSessionDate(after, -300), '2026-01-06');
});

test('cmeSessionDate: default offset is EST (−300)', () => {
  assert.equal(O.cmeSessionDate(Date.UTC(2026, 0, 5, 23, 0)), '2026-01-06');
});
