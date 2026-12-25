'use strict';
// ── detectors.ema.test.js — Playbook D's detector (2026-09-22) ──────────────
// D is Anoop's own rule: a 9/15 EMA cross on 15m, traded both sides at 1:2.
// These tests pin the two things that would quietly make the LIVE signal differ
// from the backtest that justified it:
//
//   1. the EMA seed. An EMA never fully forgets how it was seeded, so if the
//      detector seeds differently from the research script, every EMA value —
//      and therefore every cross — is subtly a different signal.
//   2. what counts as a CROSS. Two EMAs touching is not a cross, and a cross
//      read off the still-forming bar is not a signal, it is a hope. Both are
//      pinned here because both would inflate the live record relative to the
//      measured one.

const { test } = require('node:test');
const assert = require('node:assert');
const D = require('../detectors');

// A rise after a fall, which is what makes a fast EMA cross a slow one upward.
function series(nDown, nUp, step) {
  const s = step || 1;
  const out = [];
  let p = 30000;
  for (let i = 0; i < nDown; i++) { out.push(p); p -= s; }
  for (let i = 0; i < nUp; i++) { out.push(p); p += s; }
  return out.map((c, i) => ({ open: c, high: c + 2, low: c - 2, close: c, time: 1000 + i * 900 }));
}

test('emaSeries seeds with the SMA of the first period bars', () => {
  const bars = series(0, 0).concat([10, 20, 30, 40, 50].map((c) => ({ close: c })));
  const e = D.emaSeries(bars, 5);
  assert.strictEqual(e[4], 30, 'seed is the mean of the first 5 closes');
  assert.deepStrictEqual(e.slice(0, 4), [null, null, null, null]);
});

test('emaSeries applies the standard alpha of 2/(n+1)', () => {
  const closes = [10, 20, 30, 40, 50, 60];
  const e = D.emaSeries(closes.map((c) => ({ close: c })), 5);
  // seed 30 at index 4; then 60 * (2/6) + 30 * (4/6) = 40
  assert.strictEqual(e[5], 40);
});

test('emaSeries refuses rather than seeding across a hole', () => {
  const bars = [{ close: 1 }, { close: 2 }, { close: null }, { close: 4 }, { close: 5 }, { close: 6 }];
  const e = D.emaSeries(bars, 5);
  assert.ok(e.every((v) => v === null), 'a NaN close must not silently become part of the seed');
});

test('emaSeries returns all nulls when there is not enough history', () => {
  const e = D.emaSeries([{ close: 1 }, { close: 2 }], 9);
  assert.deepStrictEqual(e, [null, null]);
});

// Build a series whose LAST CLOSED bar is a genuine cross, then hand it over.
// Doing it by scan rather than by hand-arithmetic keeps the test honest about
// what a cross IS instead of encoding a magic index.
function upToCross() {
  const closes = series(30, 25).map((b) => b.close);
  const e9 = D.emaSeries(closes.map((c) => ({ close: c })), 9);
  const e15 = D.emaSeries(closes.map((c) => ({ close: c })), 15);
  for (let i = closes.length - 1; i > 1; i--) {
    if (e9[i] == null || e15[i] == null) continue;
    const now = Math.sign(e9[i] - e15[i]);
    const prev = Math.sign(e9[i - 1] - e15[i - 1]);
    if (now !== 0 && prev !== 0 && now !== prev) return { all: series(30, 25), i };
  }
  throw new Error('test fixture produced no cross');
}

test('a fast EMA crossing above the slow one is a BULLISH signal', () => {
  const { all, i } = upToCross();
  const bars = all.slice(0, i + 2);            // i becomes the last CLOSED bar
  const sig = D.detectEmaCrossFromBars(bars, { fast: 9, slow: 15 });
  assert.ok(sig, 'expected a signal');
  assert.strictEqual(sig.playbook, 'D');
  assert.strictEqual(sig.direction, 'BULLISH');
  assert.strictEqual(sig.barTime, bars[i].time, 'the signal bar is the cross bar');
  assert.strictEqual(sig.entryRef, bars[i].close);
});

test('the FORMING bar cannot change the signal — this is the no-lookahead pin', () => {
  const { all, i } = upToCross();
  const base = all.slice(0, i + 2);
  const quiet = D.detectEmaCrossFromBars(base, { fast: 9, slow: 15 });
  // Now make the still-open bar explode in both directions. If the detector
  // peeked at it, the signal would move or vanish.
  const spiked = base.slice();
  const last = spiked[spiked.length - 1];
  spiked[spiked.length - 1] = { open: last.open, high: last.high + 500, low: last.low - 500, close: last.close + 400, time: last.time };
  const noisy = D.detectEmaCrossFromBars(spiked, { fast: 9, slow: 15 });
  assert.strictEqual(noisy.direction, quiet.direction, 'the forming bar must not reach the decision');
  assert.strictEqual(noisy.barTime, quiet.barTime);
});

test('a down-cross is BEARISH', () => {
  const closes = series(30, 25).map((b) => b.close);
  const e9 = D.emaSeries(closes.map((c) => ({ close: c })), 9);
  const e15 = D.emaSeries(closes.map((c) => ({ close: c })), 15);
  let idx = -1;
  for (let i = closes.length - 1; i > 1; i--) {
    if (e9[i] == null || e15[i] == null) continue;
    const now = Math.sign(e9[i] - e15[i]);
    const prev = Math.sign(e9[i - 1] - e15[i - 1]);
    if (now !== 0 && prev !== 0 && now !== prev) { idx = i; break; }
  }
  const bars = series(30, 25).slice(0, idx + 2);
  const sig = D.detectEmaCrossFromBars(bars, { fast: 15, slow: 9 });   // roles swapped -> the same cross reads down
  assert.ok(sig);
  assert.strictEqual(sig.direction, 'BEARISH');
});

test('no cross, no signal — a series that only trends never fires twice', () => {
  const bars = series(0, 60).map((b, i) => ({ open: b.open, high: b.high, low: b.low, close: 30000 + i * 3, time: 1000 + i * 900 }));
  const sig = D.detectEmaCrossFromBars(bars, { fast: 9, slow: 15 });
  assert.strictEqual(sig, null, 'one clean trend produces one cross at most, not a signal every bar');
});

test('the EMAs TOUCHING is not a cross', () => {
  // Flat closes make both EMAs identical, so the difference is exactly 0. Acting
  // on that would fire on every touch in a range — the single most common way an
  // EMA-crossover rule manufactures signals that do not exist.
  const flat = new Array(40).fill(0).map((_, i) => ({ open: 100, high: 101, low: 99, close: 100, time: 1000 + i * 900 }));
  assert.strictEqual(D.detectEmaCrossFromBars(flat, { fast: 9, slow: 15 }), null);
});

test('too little history is refused, not guessed', () => {
  assert.strictEqual(D.detectEmaCrossFromBars([{ open: 1, high: 2, low: 0, close: 1 }], {}), null);
  assert.strictEqual(D.detectEmaCrossFromBars([], {}), null);
  assert.strictEqual(D.detectEmaCrossFromBars(null, {}), null);
});

test('malformed bars are refused rather than producing a phantom cross', () => {
  const bars = series(40, 20);
  bars[bars.length - 2] = { open: 1, high: 2, low: 0, close: null, time: 9 };
  assert.strictEqual(D.detectEmaCrossFromBars(bars, { fast: 9, slow: 15 }), null);
});

test('the spread is RECORDED, never gated on', () => {
  const { all, i } = upToCross();
  const sig = D.detectEmaCrossFromBars(all.slice(0, i + 2), { fast: 9, slow: 15 });
  assert.ok(Number.isFinite(sig.spreadPoints));
  // At a cross the two EMAs are passing through each other, so the spread is
  // near zero BY DEFINITION. A threshold on it would reject almost everything —
  // measured on 2026-09-22, separation at the cross is ~0.025 ATR at the median
  // and ANY useful cut wiped the sample out. It is stored for forward study.
  assert.ok(sig.spreadPoints >= 0);
});
