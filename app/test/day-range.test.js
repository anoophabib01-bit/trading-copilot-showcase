'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { dayRanges, rangeContext, rangeLine, MIN_DAYS } = require('../day-range.js');

// One "day" per 86400s, keyed by its index, so the tests do not depend on any rollover rule.
const dayKeyOf = (ms) => 'd' + String(Math.floor(ms / 86400000)).padStart(3, '0');
const bar = (day, hour, low, high) => ({ time: day * 86400 + hour * 3600, open: low, high, low, close: high });

// `ranges[i]` is day i's full range, built from two bars so high and low come from different bars.
function history(ranges) {
  const bars = [];
  ranges.forEach((r, day) => {
    bars.push(bar(day, 1, 100, 100 + r / 2));
    bars.push(bar(day, 2, 100 - r / 2, 100));
  });
  return bars;
}

test('dayRanges folds bars into one high-low range per day, oldest first', () => {
  const days = dayRanges(history([10, 40]), dayKeyOf);
  assert.deepEqual(days.map((d) => [d.day, d.range]), [['d000', 10], ['d001', 40]]);
});

test('dayRanges skips unreadable bars instead of counting them as zero', () => {
  const bars = history([10]).concat([{ time: 3600 * 3, high: NaN, low: 1 }, null, { time: 'x', high: 5, low: 1 }]);
  assert.deepEqual(dayRanges(bars, dayKeyOf).map((d) => d.range), [10]);
});

test('today is compared with the median of the prior full days', () => {
  // day 0 is the truncated oldest day and is dropped; days 1-5 are the sample; day 6 is today.
  const ctx = rangeContext(history([999, 100, 200, 300, 400, 500, 420]), { dayKeyOf, todayKey: 'd006' });
  assert.equal(ctx.n, 5);
  assert.equal(ctx.medianRange, 300);
  assert.equal(ctx.range, 420);
  assert.equal(ctx.pctOfNormal, 140);
});

test('the oldest day in the window never enters the sample', () => {
  const ranges = [1].concat(new Array(MIN_DAYS).fill(100), [50]);
  const ctx = rangeContext(history(ranges), { dayKeyOf, todayKey: dayKeyOf(86400000 * (ranges.length - 1)) });
  assert.equal(ctx.medianRange, 100);
});

test('only the last `lookback` days are used', () => {
  const ranges = [1, 900, 900, 900].concat(new Array(5).fill(100), [100]);
  const ctx = rangeContext(history(ranges), { dayKeyOf, todayKey: 'd009', lookback: 5 });
  assert.equal(ctx.n, 5);
  assert.equal(ctx.medianRange, 100);
});

test('too few prior days is no answer, not a thin one', () => {
  const ranges = [1].concat(new Array(MIN_DAYS - 1).fill(100), [50]);
  assert.equal(rangeContext(history(ranges), { dayKeyOf, todayKey: dayKeyOf(86400000 * (ranges.length - 1)) }), null);
});

test('no bars for today is no answer', () => {
  assert.equal(rangeContext(history([1, 100, 100, 100, 100, 100]), { dayKeyOf, todayKey: 'd099' }), null);
  assert.equal(rangeContext([], { dayKeyOf, todayKey: 'd000' }), null);
});

test('rangeLine states the range, the percent and the sample size', () => {
  const line = rangeLine({ range: 312.5, medianRange: 223.25, n: 20, pctOfNormal: 140 });
  assert.ok(line.includes('312.5'));
  assert.ok(line.includes('140%'));
  assert.ok(line.includes('223.3'));
  assert.ok(line.includes('20 trading days'));
});

test('rangeLine keeps small forex-sized ranges readable', () => {
  assert.ok(rangeLine({ range: 0.00812, medianRange: 0.0064, n: 12, pctOfNormal: 127 }).includes('0.00812'));
});

test('rangeLine is empty when there is no answer', () => {
  assert.equal(rangeLine(null), '');
});

// ── Cloud desk: no bars, only the Connector's `levels` result ────────────────
const { foldLevelsResult, cloudRangeContext } = require('../day-range.js');
const lv = (last, o) => ({ last, levels: Object.entries(o || {}).map(([key, price]) => ({ key, price })) });

test('a levels result gives yesterday\'s full range once per day', () => {
  let s = foldLevelsResult(null, lv(100, { pdh: 130, pdl: 90 }), 'd002').state;
  s = foldLevelsResult(s, lv(101, { pdh: 130, pdl: 90 }), 'd002').state;
  assert.deepEqual(s.prior, { d002: 40 });
});

test('today\'s high and low come from the sampled price and the session boxes', () => {
  let s = foldLevelsResult(null, lv(100, { asiaHigh: 108, asiaLow: 97, londonHigh: 112, londonLow: 99 }), 'd002').state;
  assert.deepEqual([s.high, s.low], [112, 97]);
  s = foldLevelsResult(s, lv(120), 'd002').state;
  s = foldLevelsResult(s, lv(95), 'd002').state;
  assert.deepEqual([s.high, s.low], [120, 95]);
});

test('a new trading day starts today\'s high and low again and keeps the history', () => {
  let s = foldLevelsResult(null, lv(100, { pdh: 130, pdl: 90, asiaHigh: 150, asiaLow: 50 }), 'd002').state;
  s = foldLevelsResult(s, lv(200, { pdh: 150, pdl: 50 }), 'd003').state;
  assert.deepEqual([s.day, s.high, s.low], ['d003', 200, 200]);
  assert.deepEqual(s.prior, { d002: 40, d003: 100 });
});

test('fold reports whether anything changed, and what', () => {
  const a = foldLevelsResult(null, lv(100, { pdh: 130, pdl: 90 }), 'd002');
  assert.deepEqual([a.changed, a.priorChanged], [true, true]);
  const b = foldLevelsResult(a.state, lv(100, { pdh: 130, pdl: 90 }), 'd002');
  assert.deepEqual([b.changed, b.priorChanged], [false, false]);
  const c = foldLevelsResult(b.state, lv(101, { pdh: 130, pdl: 90 }), 'd002');
  assert.deepEqual([c.changed, c.priorChanged], [true, false]);
});

test('an unreadable result changes nothing', () => {
  const a = foldLevelsResult(null, lv(100, { pdh: 130, pdl: 90 }), 'd002');
  for (const bad of [null, {}, { last: 'x', levels: 'y' }, lv(NaN, { pdh: 'a', pdl: 90 })]) {
    const b = foldLevelsResult(a.state, bad, 'd002');
    assert.equal(b.changed, false);
    assert.deepEqual(b.state, a.state);
  }
});

test('the history is capped, oldest days dropped first', () => {
  let s = null;
  for (let i = 0; i < 60; i++) s = foldLevelsResult(s, lv(100, { pdh: 110 + i, pdl: 100 }), dayKeyOf(86400000 * i)).state;
  const keys = Object.keys(s.prior).sort();
  assert.equal(keys.length, 40);
  assert.equal(keys[keys.length - 1], 'd059');
});

test('cloud context: today against the median of the stored days, marked as a floor', () => {
  let s = null;
  [100, 200, 300, 400, 500].forEach((r, i) => { s = foldLevelsResult(s, lv(1000, { pdh: 1000 + r, pdl: 1000 }), dayKeyOf(86400000 * i)).state; });
  s = foldLevelsResult(s, lv(1420), 'd004').state;
  const ctx = cloudRangeContext(s);
  assert.deepEqual([ctx.range, ctx.medianRange, ctx.n, ctx.pctOfNormal, ctx.atLeast], [420, 300, 5, 140, true]);
  assert.ok(rangeLine(ctx).includes('at least 420'));
});

test('cloud context: no answer until enough days are stored, or before today has a price', () => {
  let s = null;
  [100, 200, 300, 400].forEach((r, i) => { s = foldLevelsResult(s, lv(1000, { pdh: 1000 + r, pdl: 1000 }), dayKeyOf(86400000 * i)).state; });
  assert.equal(cloudRangeContext(s), null);
  assert.equal(cloudRangeContext(null), null);
  assert.equal(cloudRangeContext({ day: 'd009', high: null, low: null, prior: { a: 1, b: 1, c: 1, d: 1, e: 1 } }), null);
});
