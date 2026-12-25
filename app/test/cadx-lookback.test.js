'use strict';
// ── cadx-lookback.test.js (2026-09-22) ────────────────────────────────────
// This script exists to CLOSE a question, so its arithmetic has to be right —
// a wrong hit rate at every lookback (which is exactly what a missing outcome
// field produced on its first run) would have closed it for the wrong reason.

const test = require('node:test');
const assert = require('node:assert');
const L = require('../scripts/cadx-lookback');

function row(over) {
  return Object.assign({ file: 'a.json', t: 0, day: 'd1', riskPoints: 40, points: 10,
    contracts: 2, outcome: 'target' }, over || {});
}

test('tradable keeps only what a 2-contract account can afford at the cap', () => {
  // $300 / ($2 x 2) = 75 points is the boundary; the rule is "exceeds".
  assert.equal(L.tradable([row({ riskPoints: 75 })]).length, 1);
  assert.equal(L.tradable([row({ riskPoints: 75.5 })]).length, 0);
  assert.equal(L.tradable([row({ riskPoints: 20 })]).length, 1);
});

test('value charges commission on both sides per contract', () => {
  // 10pt x $2 x 2c = $40 gross, minus 2 x $0.95 x 2 = $3.80
  assert.ok(Math.abs(L.value(row({ points: 10 })) - 36.2) < 1e-9);
});

test('stats counts distinct DAYS, not trades', () => {
  const st = L.stats([row({ day: 'd1' }), row({ day: 'd1' }), row({ day: 'd2' })]);
  assert.equal(st.days, 2);
});

test('stats derives the hit rate from outcome, and zero hits is not 100%', () => {
  const st = L.stats([row({ outcome: 'stop', points: -20 }), row({ outcome: 'stop', points: -20 })]);
  assert.equal(st.hitRate, 0);
  const mixed = L.stats([row({ outcome: 'target' }), row({ outcome: 'stop', points: -20 })]);
  assert.equal(mixed.hitRate, 0.5);
});

test('stats reports per-signal yield over TRADABLE signals only', () => {
  const st = L.stats([row({ riskPoints: 20 }), row({ riskPoints: 500, points: 999 })]);
  assert.equal(st.tradable, 1);
  assert.ok(Number.isFinite(st.perSignal));
  // the unaffordable 500-point row must not inflate the yield
  assert.ok(Math.abs(st.perSignal - 36.2) < 1e-9);
});

test('an empty set yields nulls rather than NaN or Infinity', () => {
  const st = L.stats([]);
  assert.equal(st.tradable, 0);
  assert.equal(st.days, 0);
  assert.equal(st.net, 0);
  assert.equal(st.profitFactor, null);
  assert.equal(st.perSignal, null);
});

test('the cap constants are the ones the live account runs', () => {
  assert.equal(L.CAP_USD, 300);
  assert.equal(L.CONTRACTS, 2);
});
