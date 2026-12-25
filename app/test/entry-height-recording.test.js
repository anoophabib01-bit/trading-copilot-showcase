'use strict';
// ── entry-height-recording.test.js (2026-09-22) ────────────────────────────
// Round 29 measured that C-ADX signals whose entry bar exceeds ~1.4 ATR hit
// target 16% of the time against 50% for narrower ones. That finding is worth
// nothing forward unless the measure is actually RECORDED, so this pins the
// whole chain: detector supplies it, recorder persists it, absence stays absent.

const test = require('node:test');
const assert = require('node:assert');
const detectors = require('../detectors');
const shadowRecorder = require('../shadow-recorder');

// A clean one-way move: every bar opens where the last closed, closes 12 up.
// ADX climbs well past 35 and +DI stays ahead of -DI, so the four gates pass.
function uptrend(n) {
  const bars = [];
  let px = 20000;
  for (let k = 0; k < n; k++) {
    const o = px, c = px + 12, h = c + 2, l = o - 2;
    bars.push({ time: 1700000000 + k * 3600, open: o, high: h, low: l, close: c });
    px = c;
  }
  return bars;
}

test('the detector supplies ATR and the bar height it is a ratio of', () => {
  const bars = uptrend(60);
  const sig = detectors.detectAdxBreakoutFromBars(bars.concat([bars[bars.length - 1]]),
    { period: 14, adxMin: 35, lookback: 5 });
  assert.ok(sig, 'fixture must actually produce a signal or this test proves nothing');
  assert.ok(Number.isFinite(sig.atr) && sig.atr > 0, 'atr must be a positive number');
  assert.ok(Number.isFinite(sig.barHeightPoints), 'barHeightPoints must be a number');
  const last = bars[bars.length - 1];
  assert.equal(sig.barHeightPoints, Math.round((last.close - last.low) * 100) / 100);
});

test('the detector stays rule-free — it reports facts, not ratios', () => {
  const bars = uptrend(60);
  const sig = detectors.detectAdxBreakoutFromBars(bars.concat([bars[bars.length - 1]]),
    { period: 14, adxMin: 35, lookback: 5 });
  // riskAtrMultiple needs the buffer, which lives in rules.json. The detector
  // must not learn it, so the ratio is formed in shadow-recorder instead.
  assert.equal(sig.riskAtrMultiple, undefined);
});

test('the recorder persists the ratio the study is about', () => {
  const row = shadowRecorder.buildMachineOrder(
    { playbook: 'C-ADX', direction: 'BULLISH', entry: 100, stop: 90, target: 120,
      riskPoints: 10, atr: 5, barHeightPoints: 7 },
    { contracts: 2, pointValue: 2 });
  assert.equal(row.riskAtrMultiple, 2);        // 10 / 5
  assert.equal(row.atr, 5);
  assert.equal(row.barHeightPoints, 7);
});

test('a 1.4 ATR bar records as 1.4 — the exact value the split uses', () => {
  const row = shadowRecorder.buildMachineOrder(
    { playbook: 'C-ADX', entry: 100, stop: 93, target: 114, riskPoints: 7, atr: 5 },
    { contracts: 2, pointValue: 2 });
  assert.equal(row.riskAtrMultiple, 1.4);
});

test('an absent ATR stays absent rather than becoming a zero', () => {
  // A 0 here would read as the narrowest possible bar and quietly file every
  // other playbook into the "good" bucket of the split.
  const row = shadowRecorder.buildMachineOrder(
    { playbook: 'B', entry: 100, stop: 90, riskPoints: 10 },
    { contracts: 2, pointValue: 2 });
  assert.equal(row.atr, null);
  assert.equal(row.riskAtrMultiple, null);
  assert.equal(row.barHeightPoints, null);
});

test('a zero or non-finite ATR never yields Infinity', () => {
  for (const bad of [0, -1, NaN, Infinity, 'x', null, undefined]) {
    const row = shadowRecorder.buildMachineOrder(
      { playbook: 'C-ADX', entry: 100, stop: 90, riskPoints: 10, atr: bad },
      { contracts: 2, pointValue: 2 });
    assert.ok(row.riskAtrMultiple === null || Number.isFinite(row.riskAtrMultiple),
      'atr=' + String(bad) + ' produced ' + row.riskAtrMultiple);
  }
});

test('the ratio is rounded to two places so rows stay comparable', () => {
  const row = shadowRecorder.buildMachineOrder(
    { playbook: 'C-ADX', entry: 100, stop: 90, riskPoints: 10, atr: 3 },
    { contracts: 2, pointValue: 2 });
  assert.equal(row.riskAtrMultiple, 3.33);     // 10/3 = 3.333...
});
