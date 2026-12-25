'use strict';
// ── advice-grader.test.js (2026-09-24) ─────────────────────────────────────
const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../advice-grader');

test('parses "cap at 6" into a sizeCap check', () => {
  const c = G.parseLoopDecision('Cap tomorrow at 6 contracts total.');
  assert.deepStrictEqual(c, { kind: 'sizeCap', cap: 6 });
});

test('parses "stand down" / "session is over" into a standDown check', () => {
  assert.deepStrictEqual(G.parseLoopDecision('Stand down — no more trades.'), { kind: 'standDown' });
  assert.deepStrictEqual(G.parseLoopDecision('The session is over.'), { kind: 'standDown' });
});

test('parses "stop trading after N losses"', () => {
  const c = G.parseLoopDecision('Stop trading after two losses.');
  assert.deepStrictEqual(c, { kind: 'stopAfterLosses', n: 2 });
});

test('uncheckable prose grades to null — and that is the finding', () => {
  assert.strictEqual(G.parseLoopDecision('Be more disciplined tomorrow.'), null);
  assert.strictEqual(G.parseLoopDecision('Trust the process.'), null);
});

test('sizeCap grades held when today stayed under the cap', () => {
  const o = G.grade({ kind: 'sizeCap', cap: 6 }, { maxSize: 4 });
  assert.strictEqual(o.held, true);
  assert.match(o.evidence, /max size was 4/);
});

test('sizeCap grades broken when today exceeded the cap', () => {
  const o = G.grade({ kind: 'sizeCap', cap: 6 }, { maxSize: 10 });
  assert.strictEqual(o.held, false);
});

test('standDown grades held only when nothing was traded today', () => {
  assert.strictEqual(G.grade({ kind: 'standDown' }, { tradedAtAll: false }).held, true);
  assert.strictEqual(G.grade({ kind: 'standDown' }, { tradedAtAll: true }).held, false);
});

test('stopAfterLosses grades held when he did not trade past the Nth loss', () => {
  assert.strictEqual(G.grade({ kind: 'stopAfterLosses', n: 2 }, { tradesAfterLossN: 0 }).held, true);
  assert.strictEqual(G.grade({ kind: 'stopAfterLosses', n: 2 }, { tradesAfterLossN: 3 }).held, false);
});

test('a missing measure grades UNCHECKABLE, never a guess', () => {
  const o = G.grade({ kind: 'sizeCap', cap: 6 }, {});
  assert.strictEqual(o.held, null);
  assert.match(o.evidence, /not measurable/);
});

test('summarize names the check and the verdict', () => {
  assert.match(G.summarize({ kind: 'sizeCap', cap: 6 }, { held: true, evidence: 'max size was 4' }), /HELD/);
  assert.match(G.summarize({ kind: 'standDown' }, { held: false, evidence: 'he traded today' }), /BROKEN/);
  assert.match(G.summarize(null, null), /no machine-checkable instruction/);
});

// ── the cycle-coach habits (2026-09-24) ─────────────────────────────────────
test('parseHabit maps a stop_habit choice to a measurable proxy', () => {
  const c = G.parseHabit('stop_habit', 'size_up');
  assert.strictEqual(c.kind, 'habit');
  assert.strictEqual(c.measure, 'overCapCount');
  assert.strictEqual(c.want, 0);
});

test('parseHabit returns null for an unknown choice — honest, not invented', () => {
  assert.strictEqual(G.parseHabit('stop_habit', 'bogus'), null);
  assert.strictEqual(G.parseHabit('nonsense', 'x'), null);
});

test('a habit grades HELD when the measure stayed at zero', () => {
  const c = G.parseHabit('stop_habit', 'size_up');
  assert.strictEqual(G.grade(c, { overCapCount: 0 }).held, true);
});

test('a habit grades BROKEN when the behaviour recurred', () => {
  const c = G.parseHabit('stop_habit', 'skip_signals');
  assert.strictEqual(G.grade(c, { skippedWinners: 2 }).held, false);
  assert.match(G.grade(c, { skippedWinners: 2 }).evidence, /skippedWinners was 2/);
});

test('repeat_habit "hold winners" grades against exitedEarlyWinners', () => {
  const c = G.parseHabit('repeat_habit', 'hold_winners');
  assert.strictEqual(c.measure, 'exitedEarlyWinners');
  assert.strictEqual(G.grade(c, { exitedEarlyWinners: 0 }).held, true);
  assert.strictEqual(G.grade(c, { exitedEarlyWinners: 3 }).held, false);
});

test('summarize names a habit and a week commitment', () => {
  assert.match(G.summarize(G.parseHabit('stop_habit', 'early_exits'), { held: false, evidence: 'exitedEarlyWinners was 1' }), /BROKEN.*exiting winners early/);
  assert.match(G.summarize({ kind: 'commitment', label: 'Max size 2 lots' }, { held: true, evidence: 'Biggest position was 2.' }), /HELD.*Max size 2 lots/);
});
