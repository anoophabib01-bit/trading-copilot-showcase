'use strict';
// ── archive-schedule.test.js (2026-09-22) ─────────────────────────────────
// The whole point of this module is ONE invariant: a poll must look back
// further than the time between polls, or the bars in between are lost forever
// and the archive can never recover them. That is what these pin.

const test = require('node:test');
const assert = require('node:assert');
const S = require('../archive-schedule');

const RULES = (timeframes) => ({ archivePoll: { enabled: true, timeframes: timeframes } });

test('a pull that re-reads more than its own interval is gap-free', () => {
  const e = S.normaliseEntry({ tf: '5', count: 300, everyMin: 30 });
  assert.equal(e.coversMin, 1500);       // 300 bars x 5 minutes
  assert.equal(e.gapFree, true);
  assert.equal(e.overlapFactor, 50);
});

test('a pull that re-reads LESS than its interval is refused, not run', () => {
  // 10 bars at 5m re-reads 50 minutes; polling every 60 leaves 10 minutes that
  // the next pull will never look back far enough to see.
  const e = S.normaliseEntry({ tf: '5', count: 10, everyMin: 60 });
  assert.equal(e.gapFree, false);
  const s = S.resolveSchedule(RULES([{ tf: '5', count: 10, everyMin: 60 }]));
  assert.equal(s.entries.length, 0);
  assert.equal(s.refused.length, 1);
  assert.match(s.refused[0].reason, /would leave a gap/);
});

test('the boundary itself is gap-free — exactly touching is enough', () => {
  // 10 bars x 60m = 600 minutes, polled every 600: the windows abut exactly.
  assert.equal(S.normaliseEntry({ tf: '60', count: 10, everyMin: 600 }).gapFree, true);
  assert.equal(S.normaliseEntry({ tf: '60', count: 10, everyMin: 601 }).gapFree, false);
});

test('an unknown timeframe is unusable rather than silently 1m', () => {
  assert.equal(S.normaliseEntry({ tf: '7', count: 300, everyMin: 60 }), null);
  assert.equal(S.normaliseEntry({ tf: '', count: 300, everyMin: 60 }), null);
  assert.equal(S.normaliseEntry(null), null);
});

test('a missing or nonsense interval is unusable', () => {
  assert.equal(S.normaliseEntry({ tf: '5', count: 300 }), null);
  assert.equal(S.normaliseEntry({ tf: '5', count: 300, everyMin: 0 }), null);
  assert.equal(S.normaliseEntry({ tf: '5', count: 300, everyMin: 'x' }), null);
  assert.equal(S.normaliseEntry({ tf: '5', count: 300, everyMin: 99999 }), null);
});

test('a missing count falls back to the default rather than pulling nothing', () => {
  assert.equal(S.normaliseEntry({ tf: '15', everyMin: 60 }).count, S.DEFAULT_COUNT);
});

test('a count beyond the MCP ceiling is refused as a truncation, not a bigger window', () => {
  // tradingview-mcp caps one pull at MAX_OHLCV_BARS; asking for 5000 would
  // silently return 500 and the schedule would believe it covered 75 hours.
  assert.equal(S.normaliseEntry({ tf: '60', count: 5000, everyMin: 720 }).count, S.DEFAULT_COUNT);
  assert.equal(S.normaliseEntry({ tf: '60', count: 500, everyMin: 720 }).count, 500);
});

test('a disabled poll yields no entries at all', () => {
  const s = S.resolveSchedule({ archivePoll: { enabled: false, timeframes: [{ tf: '5', count: 300, everyMin: 30 }] } });
  assert.equal(s.enabled, false);
  assert.equal(s.entries.length, 0);
});

test('a missing archivePoll block is treated as disabled, not as a default schedule', () => {
  assert.equal(S.resolveSchedule({}).entries.length, 0);
  assert.equal(S.resolveSchedule(null).entries.length, 0);
});

test('one bad entry does not stop the good ones', () => {
  const s = S.resolveSchedule(RULES([
    { tf: '5', count: 300, everyMin: 30 },
    { tf: '5', count: 5, everyMin: 600 },     // refuses
    { tf: '60', count: 300, everyMin: 720 },
  ]));
  assert.equal(s.entries.length, 2);
  assert.equal(s.refused.length, 1);
});

test('describeEntry names the overlap, which is the thing worth seeing', () => {
  const d = S.describeEntry(S.normaliseEntry({ tf: '15', count: 300, everyMin: 120 }));
  assert.match(d, /15m/);
  assert.match(d, /300 bars every 120m/);
  assert.match(d, /37\.5x overlap/);
});

test('THE SHIPPED SCHEDULE is gap-free at every timeframe', () => {
  // If this ever fails, rules.json is asking for a permanent hole.
  const real = require('../rules.json');
  const s = S.resolveSchedule(real);
  assert.equal(s.enabled, true, 'archive poll must ship enabled');
  assert.equal(s.refused.length, 0, 'shipped schedule must contain no refused entries');
  assert.equal(s.entries.length, 5, 'all five timeframes should be polled');
  for (const e of s.entries) {
    assert.ok(e.gapFree, e.tf + 'm is not gap-free');
    assert.ok(e.overlapFactor >= 2, e.tf + 'm overlap is thin: ' + e.overlapFactor);
  }
  // The 1m poller that already existed must survive, at its original cadence.
  const one = s.entries.find((e) => e.tf === '1');
  assert.equal(one.everyMin, 3);
  assert.equal(one.count, 300);
});
