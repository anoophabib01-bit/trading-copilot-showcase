'use strict';
// ── archive-health.test.js (2026-09-22) ───────────────────────────────────
// The completeness figure is the number that decides whether a series can be
// studied at all, so the arithmetic behind it is pinned.

const test = require('node:test');
const assert = require('node:assert');
const H = require('../scripts/archive-health');

test('a full session reads as 100%', () => {
  assert.equal(H.dayCompleteness(23, '60'), 1);
  assert.equal(H.dayCompleteness(46, '30'), 1);
  assert.equal(H.dayCompleteness(1380, '1'), 1);
});

test('the measured real values land where the report says they do', () => {
  // mnq 60m captures a complete day; mnq 1m captures about a third of one.
  assert.equal(Math.round(H.dayCompleteness(23, '60') * 100), 100);
  assert.equal(Math.round(H.dayCompleteness(521, '1') * 100), 38);
  assert.equal(Math.round(H.dayCompleteness(78, '15') * 100), 85);
});

test('an unknown timeframe yields null rather than a made-up ratio', () => {
  assert.equal(H.dayCompleteness(100, '999'), null);
  assert.equal(H.dayCompleteness(100, null), null);
});

test('a non-finite bar count yields null, not NaN', () => {
  for (const bad of [NaN, Infinity, null, undefined, 'x']) {
    assert.equal(H.dayCompleteness(bad, '60'), null);
  }
});

test('every shipped timeframe has a session size to measure against', () => {
  for (const tf of H.TFS) {
    assert.ok(Number.isFinite(H.FULL_SESSION_BARS[tf]), 'no session size for ' + tf);
  }
});

test('a day with no bars is empty, not partial', () => {
  assert.equal(H.classifyDay(0, 500), 'empty');
});

test('a sliver of a day is partial, a normal day is ok', () => {
  assert.equal(H.classifyDay(10, 500), 'partial');   // 2% of a normal day
  assert.equal(H.classifyDay(200, 500), 'ok');
  assert.equal(H.classifyDay(500, 500), 'ok');
});

test('the partial boundary is a quarter of the median', () => {
  assert.equal(H.classifyDay(124, 500), 'partial');  // just under
  assert.equal(H.classifyDay(126, 500), 'ok');       // just over
});

test('with no median to compare against, nothing is called partial', () => {
  // Claiming 'partial' without a yardstick would flag every day of a new series.
  assert.equal(H.classifyDay(5, 0), 'ok');
});

test('calendar span is inclusive of both endpoints', () => {
  assert.equal(H.calendarGapDays('2026-09-01', '2026-09-01'), 1);
  assert.equal(H.calendarGapDays('2026-09-01', '2026-09-11'), 11);
});

test('a malformed or reversed range yields 0 rather than a negative span', () => {
  assert.equal(H.calendarGapDays('2026-09-11', '2026-09-01'), 0);
  assert.equal(H.calendarGapDays('nonsense', '2026-09-01'), 0);
  assert.equal(H.calendarGapDays(null, null), 0);
});
