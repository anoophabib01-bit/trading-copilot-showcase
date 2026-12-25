'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tfToPeriod, toAppBars } = require('../nt8-bars.js');

const bar = (close_utc, over = {}) => ({ close_utc, open: 1, high: 3, low: 0.5, close: 2, volume: 10, ...over });

test('minute codes map to minutes', () => {
  assert.deepEqual(tfToPeriod('5'), { period: 'minute', value: 5 });
  assert.deepEqual(tfToPeriod('240'), { period: 'minute', value: 240 });
});

test('D maps to a day', () => assert.deepEqual(tfToPeriod('D'), { period: 'day', value: 1 }));

test('an unknown code throws', () => {
  assert.throws(() => tfToPeriod('7x'), /timeframe/);
  assert.throws(() => tfToPeriod('0'), /timeframe/);
  assert.throws(() => tfToPeriod(undefined), /timeframe/);
});

test('a 5m bar closing 14:05 opens 14:00', () => {
  const close = Date.UTC(2026, 10, 2, 14, 5) / 1000;
  assert.equal(toAppBars([bar(close)], '5')[0].time, Date.UTC(2026, 10, 2, 14, 0) / 1000);
});

for (const [tf, seconds] of [['15', 900], ['60', 3600], ['240', 14400]]) {
  test(`a ${tf}m bar opens ${seconds}s before its close`, () => {
    assert.equal(toAppBars([bar(100000)], tf)[0].time, 100000 - seconds);
  });
}

test('a daily bar keeps its session date at 00:00 UTC', () => {
  const close = Date.UTC(2026, 10, 2, 21) / 1000;
  assert.equal(toAppBars([bar(close)], 'D')[0].time, Date.UTC(2026, 10, 2) / 1000);
});

test('a shorter last bar of the session opens at the previous close', () => {
  const h = 3600;
  const closes = [18 * h + 4 * h, 26 * h, 30 * h, 34 * h, 38 * h, 41 * h];
  const bars = toAppBars(closes.map((c) => bar(c)), '240');
  assert.equal(bars[5].time, 38 * h);
  assert.equal(bars[4].time, 34 * h);
});

test('a gap between sessions keeps the full period', () => {
  const bars = toAppBars([bar(10000), bar(100000)], '60');
  assert.equal(bars[1].time, 100000 - 3600);
});

test('bars come back ascending', () => {
  assert.deepEqual(toAppBars([bar(2000), bar(1000)], '5').map((b) => b.time), [700, 1700]);
});

test('a bar with a missing price is dropped', () => {
  assert.equal(toAppBars([bar(1000, { high: null }), bar(2000)], '5').length, 1);
});

test('the result has only the app bar fields', () => {
  assert.deepEqual(toAppBars([bar(1000)], '5')[0], { time: 700, open: 1, high: 3, low: 0.5, close: 2, volume: 10 });
});
