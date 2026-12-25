'use strict';
// ── playbook-mistakes.test.js (2026-09-22) ────────────────────────────────
// The classification is the product here, so every cause is pinned, and so is
// the bar that stops the app drawing a lesson from one day of correlated
// re-signals.

const test = require('node:test');
const assert = require('node:assert');
const M = require('../playbook-mistakes');

function rec(over) {
  return Object.assign({
    playbook: 'C-ADX', day: '2026-09-01', outcome: 'stop',
    entry: 20000, stop: 19950, target: 20100, riskPoints: 50,
    points: -50, bars: 10, contracts: 2,
  }, over || {});
}

// ── classification, one cause at a time ───────────────────────────────────
test('a plan whose entry never filled is its own cause', () => {
  assert.equal(M.classifyMiss(rec({ outcome: 'nofill', points: 0 })), 'never-filled');
});

test('a stop inside two bars is "stopped-fast" — the signal was already extended', () => {
  assert.equal(M.classifyMiss(rec({ bars: 1 })), 'stopped-fast');
  assert.equal(M.classifyMiss(rec({ bars: 2 })), 'stopped-fast');
});

test('a stop after a normal hold is just "stopped", not a flaw', () => {
  assert.equal(M.classifyMiss(rec({ bars: 3 })), 'stopped');
  assert.equal(M.classifyMiss(rec({ bars: 40 })), 'stopped');
});

test('a session flatten is attributed to the session clock', () => {
  assert.equal(M.classifyMiss(rec({ outcome: 'flattened', points: -12 })), 'flattened-by-session');
});

test('a timeout underwater is separated from a timeout short of target', () => {
  assert.equal(M.classifyMiss(rec({ outcome: 'timeout', points: -20 })), 'timed-out-underwater');
  assert.equal(M.classifyMiss(rec({ outcome: 'timeout', points: 0 })), 'timed-out-underwater');
  assert.equal(M.classifyMiss(rec({ outcome: 'timeout', points: 30 })), 'timeout-under-target');
});

test('gave-back requires MFE and therefore never fires without it', () => {
  const gaveBack = rec({ bars: 9, points: -5, mfePoints: 80, riskPoints: 50 });
  assert.equal(M.classifyMiss(gaveBack), 'gave-back');
  // The identical trade with no MFE recorded falls through to the stop cause
  // rather than inventing a gave-back it cannot see.
  assert.equal(M.classifyMiss(rec({ bars: 9, points: -5 })), 'stopped');
});

test('a hit is not a miss', () => {
  assert.equal(M.classifyMiss(rec({ outcome: 'target', points: 100 })), null);
});

test('an unrecognised outcome is never classified into a real cause', () => {
  assert.equal(M.classifyMiss(rec({ outcome: 'something-new', points: -5 })), null);
  assert.equal(M.classifyMiss(rec({ outcome: 'stop', points: null })), null);
  assert.equal(M.classifyMiss(null), null);
});

// ── aggregation ───────────────────────────────────────────────────────────
test('summarise counts hits and misses and keeps every miss attributed once', () => {
  const s = M.summarise([
    rec({ outcome: 'target', points: 100 }),
    rec({ bars: 1 }),                       // stopped-fast
    rec({ bars: 20 }),                      // stopped
  ], { pointValue: 2, commissionPerContractPerSide: 0.95 });
  const pb = s.playbooks[0];
  assert.equal(pb.seen, 3);
  assert.equal(pb.hits, 1);
  assert.equal(pb.misses, 2);
  const counted = pb.causes.reduce((n, c) => n + c.count, 0);
  assert.equal(counted, pb.misses, 'every miss must be attributed exactly once');
});

test('causes are ranked by the DAMAGE they own, not by how often they fire', () => {
  const s = M.summarise([
    rec({ bars: 1, points: -10 }),   // fast, often, cheap
    rec({ bars: 1, points: -10 }),
    rec({ bars: 30, points: -400 }), // normal, once, expensive
  ], { pointValue: 2 });
  const pb = s.playbooks[0];
  assert.equal(pb.dominantCause, 'stopped', 'the expensive cause must rank first');
});

test('net USD is charged commission on both sides per contract', () => {
  const s = M.summarise([rec({ outcome: 'target', points: 10, contracts: 2 })],
    { pointValue: 2, commissionPerContractPerSide: 0.95 });
  // 10 x $2 x 2 = $40, minus 2 x $0.95 x 2 = $3.80
  assert.ok(Math.abs(s.playbooks[0].netUsd - 36.2) < 1e-9);
});

test('malformed rows are skipped without throwing', () => {
  const s = M.summarise([null, 'nope', 42, {}, rec()], { pointValue: 2 });
  assert.equal(s.records, 5);
  assert.ok(s.playbooks.length >= 1);
});

// ── the lesson bar: measured in DAYS, which is round 27 encoded ────────────
test('TWELVE re-signals on ONE day are one day of evidence, not twelve', () => {
  // This is the assertion that matters most. Twelve correlated misses were
  // exactly how a $255 "advantage" became a sizing recommendation.
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(rec({ bars: 1, points: -20, day: '2026-09-01' }));
  const s = M.summarise(rows, { pointValue: 2 });
  const lesson = s.lessons[0];
  assert.equal(lesson.formed, false, 'one day must never form a lesson');
  assert.match(lesson.reason, /not enough evidence/);
  assert.match(lesson.reason, /needs 2 more/);
  assert.equal(lesson.distinctDays, 1);
});

test('the same cause on three separate days forms a lesson', () => {
  const s = M.summarise([
    rec({ bars: 1, points: -20, day: '2026-09-01' }),
    rec({ bars: 2, points: -30, day: '2026-09-05' }),
    rec({ bars: 1, points: -25, day: '2026-09-09' }),
  ], { pointValue: 2 });
  const lesson = s.lessons[0];
  assert.equal(lesson.formed, true, lesson.reason);
  assert.equal(lesson.cause, 'stopped-fast');
  assert.equal(lesson.distinctDays, 3);
  assert.match(lesson.reason, /keeps failing the same way/);
});

test('a cause present but not dominant enough does not form a lesson', () => {
  const s = M.summarise([
    rec({ bars: 1, points: -10, day: 'd1' }),
    rec({ bars: 1, points: -10, day: 'd2' }),
    rec({ bars: 1, points: -10, day: 'd3' }),
    rec({ bars: 30, points: -500, day: 'd4' }),   // dominates the loss
  ], { pointValue: 2 });
  const fast = s.lessons[0];
  // dominant cause is the big 'stopped' loss on one day -> not enough days
  assert.equal(fast.cause, 'stopped');
  assert.equal(fast.formed, false);
});

test('a playbook with no misses forms no lesson and says so', () => {
  const s = M.summarise([rec({ outcome: 'target', points: 100 })], { pointValue: 2 });
  assert.equal(s.lessons[0].formed, false);
  assert.match(s.lessons[0].reason, /no misses/);
});

test('every lesson is explicitly advisory', () => {
  const s = M.summarise([
    rec({ bars: 1, points: -20, day: 'd1' }),
    rec({ bars: 1, points: -20, day: 'd2' }),
    rec({ bars: 1, points: -20, day: 'd3' }),
  ], { pointValue: 2 });
  assert.equal(s.lessons[0].formed, true);
  assert.equal(s.lessons[0].advisoryOnly, true);
});

test('playbooks are reported separately and worst-first', () => {
  const s = M.summarise([
    rec({ playbook: 'A', outcome: 'target', points: 200 }),
    rec({ playbook: 'B', bars: 1, points: -300 }),
  ], { pointValue: 2 });
  assert.equal(s.playbooks[0].playbook, 'B', 'the losing playbook must be reported first');
  assert.equal(s.playbooks.length, 2);
});

test('the lesson bar can be tuned but defaults to three days', () => {
  assert.equal(M.DEFAULT_LESSON_BAR.minDistinctDays, 3);
  const rows = [rec({ bars: 1, points: -20, day: 'd1' }), rec({ bars: 1, points: -20, day: 'd2' })];
  assert.equal(M.summarise(rows, { pointValue: 2 }).lessons[0].formed, false);
  assert.equal(M.summarise(rows, { pointValue: 2, lessonBar: { minDistinctDays: 2 } }).lessons[0].formed, true);
});

test('a cause that costs nothing is never promoted to a lesson', () => {
  const s = M.summarise([
    rec({ outcome: 'timeout', points: 5, day: 'd1' }),
    rec({ outcome: 'timeout', points: 5, day: 'd2' }),
    rec({ outcome: 'timeout', points: 5, day: 'd3' }),
  ], { pointValue: 2 });
  assert.equal(s.lessons[0].formed, false);
});

// ── per-row point value (2026-09-22) ──────────────────────────────────────
// MNQ prices at $2/pt and MGC at $10/pt. Summing dollars across instruments
// without honouring the row's own pv would understate one of them five-fold.
test('a row carrying its OWN point value is priced at that value', () => {
  const mnq = { playbook: 'X', day: 'd1', outcome: 'target', points: 10, contracts: 1, pointValue: 2 };
  const mgc = { playbook: 'X', day: 'd2', outcome: 'target', points: 10, contracts: 1, pointValue: 10 };
  const s = M.summarise([mnq, mgc], { pointValue: 2, commissionPerContractPerSide: 0 });
  assert.equal(s.playbooks[0].netUsd, 120);   // 20 + 100
});

test('a row without its own point value falls back to the caller default', () => {
  const r = { playbook: 'X', day: 'd1', outcome: 'target', points: 10, contracts: 1 };
  const s = M.summarise([r], { pointValue: 2, commissionPerContractPerSide: 0 });
  assert.equal(s.playbooks[0].netUsd, 20);
});

test('a nonsense point value falls back rather than poisoning the total', () => {
  for (const bad of [0, -3, NaN, 'x', null, {}]) {
    const r = { playbook: 'X', day: 'd1', outcome: 'target', points: 10, contracts: 1, pointValue: bad };
    const s = M.summarise([r], { pointValue: 2, commissionPerContractPerSide: 0 });
    assert.equal(s.playbooks[0].netUsd, 20, 'pointValue=' + String(bad));
  }
});

// ── NET vs GROSS: a cause that pays for itself is not a problem (2026-09-22) ──
test('a cause with a big GROSS loss but a NET gain does not dominate', () => {
  // This is the real shape found in the C-ADX replay: 19 flattened trades owned
  // a -$1,758 gross loss while netting +$2,225, so the bucket was ranked first
  // for fixing while actually paying for itself.
  const s = M.summarise([
    { playbook: 'X', day: 'd1', outcome: 'flattened', points: -50, contracts: 1 },
    { playbook: 'X', day: 'd2', outcome: 'flattened', points: -50, contracts: 1 },
    { playbook: 'X', day: 'd3', outcome: 'flattened', points: 400, contracts: 1 },
    { playbook: 'X', day: 'd4', outcome: 'stop', bars: 20, points: -30, contracts: 1 },
  ], { pointValue: 2, commissionPerContractPerSide: 0 });
  const pb = s.playbooks[0];
  const flat = pb.causes.find((c) => c.cause === 'flattened-by-session');
  assert.equal(flat.lossUsd, -200, 'the gross loss is still reported');
  assert.equal(flat.winUsd, 800, 'and so are the wins');
  assert.equal(flat.netUsd, 600, 'net is what the bucket actually did');
  assert.equal(pb.dominantCause, 'stopped', 'the net-LOSING cause must dominate');
});

test('a playbook whose every cause nets positive forms NO lesson', () => {
  const s = M.summarise([
    { playbook: 'X', day: 'd1', outcome: 'flattened', points: 300, contracts: 1 },
    { playbook: 'X', day: 'd2', outcome: 'flattened', points: -10, contracts: 1 },
    { playbook: 'X', day: 'd3', outcome: 'flattened', points: -10, contracts: 1 },
  ], { pointValue: 2, commissionPerContractPerSide: 0 });
  assert.equal(s.lessons[0].formed, false);
  assert.match(s.lessons[0].reason, /costs more than it earns/);
});

test('every cause carries wins, losses and a net alongside its gross loss', () => {
  const s = M.summarise([
    { playbook: 'X', day: 'd1', outcome: 'stop', bars: 1, points: -20, contracts: 1 },
  ], { pointValue: 2, commissionPerContractPerSide: 0 });
  const c = s.playbooks[0].causes[0];
  for (const k of ['count', 'wins', 'losses', 'lossUsd', 'winUsd', 'netUsd', 'distinctDays']) {
    assert.ok(c[k] !== undefined, 'cause missing ' + k);
  }
  assert.equal(c.wins, 0);
  assert.equal(c.losses, 1);
  assert.equal(c.netUsd, -40);
});
