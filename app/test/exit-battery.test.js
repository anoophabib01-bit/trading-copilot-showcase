'use strict';
// â”€â”€ exit-battery.test.js (2026-09-23) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The per-trade exit battery: Jev's typed questions for every resolved
// verdict, selected by what the verdict makes askable. Pins the three rules:
// questions match the class (a skip is never asked about its exit), the
// labels are typed words (never a confidence), and the chat line carries no
// numeric field for a percentage to leak through.

const { test } = require('node:test');
const assert = require('node:assert');
const B = require('../exit-battery');

test('a taken trade is asked about its exit, not about skipping', () => {
  const q = B.questionsFor({ verdict: 'followed-plan-WIN' });
  assert.ok(q.exit_quality, 'exit quality must be asked');
  assert.ok(q.what_drove_exit, 'what drove the exit must be asked');
  assert.ok(q.hold_truth, 'hold truth must be asked');
  assert.ok(!q.skip_reason, 'a taken trade was never skipped');
  assert.ok(!q.mistake_class, 'a followed win is not a mistake');
});

test('a skipped signal is asked why it was skipped, not about its exit', () => {
  const q = B.questionsFor({ verdict: 'skipped-WINNER' });
  assert.ok(q.skip_reason && q.skip_truth, 'the skip questions must be asked');
  assert.ok(q.mistake_class && q.blame, 'a skipped winner IS a mistake and gets the mistake read');
  assert.ok(!q.exit_quality, 'nothing was entered, so nothing has an exit');
});

test('a good skip carries the skip read but no mistake read', () => {
  const q = B.questionsFor({ verdict: 'skipped-LOSER' });
  assert.ok(q.skip_reason && q.skip_truth);
  assert.ok(!q.mistake_class, 'a good skip is not a mistake â€” reinforcement, not blame');
});

test('a pending verdict has NOTHING askable', () => {
  assert.deepStrictEqual(Object.keys(B.questionsFor({ verdict: 'pending' })), []);
});

test('every typed question is a declared type with instructions', () => {
  for (const group of Object.values(B.QUESTION_GROUPS)) {
    for (const [id, q] of Object.entries(group)) {
      assert.ok(['choice', 'noul'].includes(q.type), id + ' must be a typed question');
      assert.ok(q.instructions, id + ' must say what it asks');
      // The live API takes a criteria MAP for both choice and noul — an options
      // array 422'd every read on the first live run. Pinned here so the shape
      // can never regress to the array form.
      if (q.type === 'choice') assert.ok(q.criteria && typeof q.criteria === 'object' && Object.keys(q.criteria).length >= 2, id + ' must offer a criteria map');
      if (q.type === 'noul') assert.ok(q.criteria && q.criteria.true && q.criteria.false, id + ' noul must carry true/false criteria');
    }
  }
});

test('labelsFor turns answers into typed words â€” choice text, noul as yes/no', () => {
  const labels = B.labelsFor({
    exit_quality: { type: 'choice', choice: 'before the plan' },
    hold_truth: { type: 'noul', noul: 0.92 },
    skip_reason: { type: 'choice', choice: 'missed the alert' },
    skip_truth: { type: 'noul', noul: 0.1 },
  });
  assert.strictEqual(labels.exit_quality, 'before the plan');
  assert.strictEqual(labels.hold_truth, 'yes');
  assert.strictEqual(labels.skip_reason, 'missed the alert');
  assert.strictEqual(labels.skip_truth, 'no');
});

test('labelsFor accepts boolean noul answers too (direct API shape)', () => {
  const labels = B.labelsFor({ hold_truth: { type: 'noul', noul: true } });
  assert.strictEqual(labels.hold_truth, 'yes');
});

test('a missing answer is missing â€” labelsFor never invents one', () => {
  const labels = B.labelsFor({ exit_quality: null, what_drove_exit: undefined });
  assert.deepStrictEqual(labels, {});
});

test('describe speaks words only â€” no confidence, no probability, no percent', () => {
  const line = B.describe({ verdict: 'skipped-WINNER' }, { skip_reason: 'no conviction', mistake_class: 'skipped a plan trade', blame: 'the context' });
  assert.ok(line.includes('JEV EXIT READ'));
  assert.ok(line.includes('no conviction'));
  assert.ok(!/\d/.test(line), 'the chat line must carry no number at all: ' + line);
  assert.ok(!/confidence|%|probab/i.test(line));
});

test('describe reports a label-less read honestly instead of fabricating one', () => {
  const line = B.describe({ verdict: 'followed-plan-LOSS' }, {});
  assert.ok(line.includes('no typed labels'));
});

test('the state Jev reads is compact and structured, never prose', () => {
  const s = B.stateFor({ playbook: 'D', tf: '15', verdict: 'exited-early-WINNER', exitPnlUsd: 2.2, leftOnTableUsd: 104 });
  assert.strictEqual(s.verdict, 'exited-early-WINNER');
  assert.strictEqual(s.leftOnTableUsd, 104);
  assert.ok(!s.instructions && !s.prompt, 'no prose fields');
});

// â”€â”€ the per-day battery (Jev-first day coach, 2026-09-23) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
test('dayQuestions returns exactly the two habit questions', () => {
  const q = B.dayQuestions();
  assert.deepStrictEqual(Object.keys(q).sort(), ['repeat_habit', 'stop_habit']);
  assert.strictEqual(q.repeat_habit.type, 'choice');
  assert.strictEqual(q.stop_habit.type, 'choice');
});

test('dayStateFor carries the counted facts, no prose', () => {
  const st = B.dayStateFor({ day: '2026-09-23', trades: 2, pnl: 13.5, skippedWinners: 1, takenLosers: 0, distanceUsd: 2535.6 });
  assert.strictEqual(st.day, '2026-09-23');
  assert.strictEqual(st.trades, 2);
  assert.strictEqual(st.pnlUsd, 13.5);
  assert.strictEqual(st.skippedWinners, 1);
  assert.strictEqual(st.distanceUsd, 2535.6);
  assert.strictEqual(typeof st.note, 'string');
});

test('dayLabelsFor maps choices and ignores unanswered questions', () => {
  const l = B.dayLabelsFor({ repeat_habit: { type: 'choice', choice: 'hold winners to target' } });
  assert.deepStrictEqual(l, { repeat_habit: 'hold winners to target' });
  assert.deepStrictEqual(B.dayLabelsFor(null), {});
});

