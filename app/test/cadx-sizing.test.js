'use strict';
// ── cadx-sizing.test.js (2026-09-22) ──────────────────────────────────────
// The sizing analysis is only as good as its pickers, and its whole claim is
// arithmetic ("this rule refuses N of M signals") rather than statistical. So
// the arithmetic is what gets pinned here — and so is the episode/leave-one-out
// machinery, because that is the part that stopped a false size recommendation.

const test = require('node:test');
const assert = require('node:assert');
const S = require('../scripts/cadx-sizing');

test('fixed picker refuses a signal whose risk exceeds the cap', () => {
  assert.equal(S.fixed(2)(40, 300), 2);       // 40 x $2 x 2 = $160
  assert.equal(S.fixed(2)(80, 300), null);    // 80 x $2 x 2 = $320
  assert.equal(S.fixed(1)(100, 300), 1);      // 100 x $2 x 1 = $200
  assert.equal(S.fixed(1)(200, 300), null);   // 400
});

test('dynamic picker takes the largest size that still fits the cap', () => {
  assert.equal(S.dynamic(2)(40, 300), 2);
  assert.equal(S.dynamic(2)(80, 300), 1);     // 2c is 320, 1c is 160
  assert.equal(S.dynamic(2)(200, 300), null);
  assert.equal(S.dynamic(3)(60, 300), 2);     // 3c is 360, 2c is 240
});

test('dynamic NEVER returns a size whose risk exceeds the cap', () => {
  for (let risk = 1; risk <= 400; risk += 7) {
    for (const cap of [200, 300, 600]) {
      const c = S.dynamic(3)(risk, cap);
      if (c != null) assert.ok(risk * 2 * c <= cap, 'risk ' + risk + ' cap ' + cap + ' gave ' + c);
    }
  }
});

test('dynamic always takes at least as many signals as the fixed rule', () => {
  for (let risk = 1; risk <= 400; risk += 11) {
    const f = S.fixed(2)(risk, 300);
    const d = S.dynamic(2)(risk, 300);
    if (f != null) assert.equal(d, 2, 'dynamic must not refuse what fixed accepts at risk ' + risk);
  }
});

test('a refused signal is COUNTED, never silently dropped', () => {
  const sig = [
    { day: 'd1', riskPoints: 40, points: 50 },
    { day: 'd1', riskPoints: 200, points: 50 },
  ];
  const r = S.score(sig, 300, S.fixed(2));
  assert.equal(r.traded, 1);
  assert.equal(r.refused, 1);
  assert.equal(r.traded + r.refused, sig.length);
});

test('days counts distinct trading days, not trades', () => {
  const sig = [
    { day: 'd1', riskPoints: 10, points: 5 },
    { day: 'd1', riskPoints: 10, points: 5 },
    { day: 'd2', riskPoints: 10, points: 5 },
  ];
  assert.equal(S.score(sig, 300, S.fixed(2)).days, 2);
});

test('commission is charged both sides and can turn a tiny win into a loss', () => {
  // 0.5pt x $2 x 2c = $2 gross, minus 2 sides x $0.95 x 2c = $3.80.
  const r = S.score([{ day: 'd1', riskPoints: 10, points: 0.5 }], 300, S.fixed(2));
  assert.ok(r.net < 0, 'a sub-commission win must not be reported as profit');
  assert.equal(r.winRate, 0);
});

test('score averages risk over TRADED signals only', () => {
  const sig = [
    { day: 'd1', riskPoints: 10, points: 5 },
    { day: 'd2', riskPoints: 999, points: 5 },   // refused, must not skew avgRisk
  ];
  const r = S.score(sig, 300, S.fixed(2));
  assert.equal(r.avgRisk, 40);                   // 10pt x $2/pt x 2 contracts = $40
});

// ── episodes: the unit of INDEPENDENT evidence ────────────────────────────
const DAY = 86400;
function sig(file, dayOffset, riskPoints, points) {
  return { file, t: dayOffset * DAY, day: 'd' + dayOffset, riskPoints, points };
}

test('consecutive hourly signals are ONE episode, not many observations', () => {
  const eps = S.episodes([
    sig('a.json', 0, 10, 1), sig('a.json', 0.04, 10, 1), sig('a.json', 0.08, 10, 1),
  ], 3);
  assert.equal(eps.length, 1);
  assert.equal(eps[0].rows.length, 3);
});

test('a gap longer than the episode window starts a new episode', () => {
  const eps = S.episodes([sig('a.json', 0, 10, 1), sig('a.json', 5, 10, 1)], 3);
  assert.equal(eps.length, 2);
  assert.equal(eps[0].start, 'd0');
  assert.equal(eps[1].start, 'd5');
});

test('a file boundary always starts a new episode', () => {
  const eps = S.episodes([sig('a.json', 0, 10, 1), sig('b.json', 0, 10, 1)], 3);
  assert.equal(eps.length, 2);
});

test('episodes neither lose nor duplicate a signal', () => {
  const sigs = [
    sig('a.json', 0, 10, 1), sig('a.json', 0.1, 10, 1),
    sig('a.json', 10, 10, 1),
    sig('b.json', 0, 10, 1), sig('b.json', 0.2, 10, 1),
  ];
  const eps = S.episodes(sigs, 3);
  const total = eps.reduce((n, e) => n + e.rows.length, 0);
  assert.equal(total, sigs.length);
});

// ── leaveOneOut: the test that killed the 1-contract recommendation ────────
test('leaveOneOut reports one run per episode, each skipping that episode', () => {
  const eps = S.episodes([
    sig('a.json', 0, 10, 5), sig('a.json', 20, 10, 5), sig('a.json', 40, 10, 5),
  ], 3);
  const loo = S.leaveOneOut(eps, 300, S.fixed(2), 300, S.fixed(1));
  assert.equal(loo.length, 3);
  assert.equal(loo[0].skipped.start, 'd0');
});

test('leaveOneOut exposes a result carried by a SINGLE episode', () => {
  // Episode A is a huge 2c win that 1c cannot match; episodes B and C are flat.
  // Pooled, 2c wins. Drop A and the comparison becomes meaningless — the point
  // is that the diff must move sharply, which is the signal we act on.
  const eps = S.episodes([
    sig('a.json', 0, 10, 300),    // risk 10pt -> affordable at 2c ($40)
    sig('a.json', 20, 10, 5),
    sig('a.json', 40, 10, 5),
  ], 3);
  const loo = S.leaveOneOut(eps, 300, S.fixed(2), 300, S.fixed(1));
  const dropA = loo[0].diff;
  const dropB = loo[1].diff;
  // Dropping the episode that CARRIES the result collapses the difference to
  // near nothing, while dropping a flat episode leaves the big difference intact.
  // That asymmetry is exactly the signature of a result resting on one episode.
  assert.ok(Math.abs(dropA) * 10 < Math.abs(dropB),
    'removing the carrying episode must collapse the diff, not preserve it');
});

test('leaveOneOut with a single episode yields no evidence at all', () => {
  const eps = S.episodes([sig('a.json', 0, 10, 5)], 3);
  const loo = S.leaveOneOut(eps, 300, S.fixed(2), 300, S.fixed(1));
  assert.equal(loo.length, 1);
  assert.equal(loo[0].diff, 0);   // nothing left to compare
});

test('the episode gap constant is the documented three days', () => {
  assert.equal(S.EPISODE_GAP_DAYS, 3);
});
