'use strict';
// ── signal-verdict.test.js (2026-09-23) ────────────────────────────────────
// The six verdicts are the vocabulary the two Cycle Coaches and THE LOOP will
// speak. Each pins one behaviour change Anoop asked for: the skipped winner is
// the loudest, the good skip is REINFORCED (a system that only punishes would
// teach him to take every signal, which is the opposite of healing).

const { test } = require('node:test');
const assert = require('node:assert');
const SV = require('../signal-verdict');

const WON = { playbook: 'D', tf: '15', hit: 'target', signalTs: 1, setupId: 'a' };
const LOST = { playbook: 'D', tf: '15', hit: 'stop', signalTs: 2, setupId: 'b' };

test('skipped-WINNER is the painful one, and it says so', () => {
  const v = SV.verdictFor(WON, { taken: false });
  assert.strictEqual(v.verdict, 'skipped-WINNER');
  assert.match(SV.describe(Object.assign({}, v, { leftOnTableUsd: 104 })), /left \$104\.00 on the table/);
  assert.match(SV.describe(v), /NOT taken as per plan/);
});

test('exited-early-WINNER measures the cost of leaving before target', () => {
  const v = SV.verdictFor(WON, { taken: true, exitedEarly: true, exitPnlUsd: 2.2 });
  assert.strictEqual(v.verdict, 'exited-early-WINNER');
  assert.match(SV.describe(v), /exited before the target/);
});

test('followed-plan-WIN is the plan working', () => {
  const v = SV.verdictFor(WON, { taken: true, heldToTarget: true });
  assert.strictEqual(v.verdict, 'followed-plan-WIN');
});

test('skipped-LOSER is a GOOD skip and must be reinforced, not punished', () => {
  const v = SV.verdictFor(LOST, { taken: false });
  assert.strictEqual(v.verdict, 'skipped-LOSER');
  assert.match(SV.describe(v), /Good skip/);
});

test('exited-early-LOSS is an unplanned exit that avoided pain', () => {
  const v = SV.verdictFor(LOST, { taken: true, exitedEarly: true });
  assert.strictEqual(v.verdict, 'exited-early-LOSS');
});

test('followed-plan-LOSS is the honest loss', () => {
  const v = SV.verdictFor(LOST, { taken: true, heldToTarget: true });
  assert.strictEqual(v.verdict, 'followed-plan-LOSS');
  assert.match(SV.describe(v), /honest loss/);
});

test('an unresolved signal has NO verdict yet', () => {
  const v = SV.verdictFor({ playbook: 'D', hit: null }, { taken: true });
  assert.strictEqual(v.verdict, 'pending');
});

test('a taken trade that cannot be classified stays pending, never guessed', () => {
  const v = SV.verdictFor(WON, { taken: true });
  assert.strictEqual(v.verdict, 'pending');
});

test('describe never claims dollars that are not there', () => {
  const v = SV.verdictFor(WON, { taken: false });
  assert.ok(!SV.describe(v).includes('left $'), 'a skipped winner without a figure must not invent one');
});

// ── cardDetail: the folded card body (2026-09-23) ─────────────────────────
test('cardDetail carries the reason and the measured dollars', () => {
  const v = Object.assign({}, SV.verdictFor(WON, { taken: false }), { leftOnTableUsd: 104 });
  const d = SV.cardDetail(v);
  assert.ok(d.includes('VERDICT: skipped-WINNER'));
  assert.ok(d.includes('Why: '), 'the reason is the body of the card');
  assert.ok(d.includes('$104.00'), 'the left-on-table figure must survive into the card');
});

test('cardDetail never invents a dollar figure the verdict does not carry', () => {
  const v = SV.verdictFor(WON, { taken: true, heldToTarget: true });
  const d = SV.cardDetail(v);
  assert.ok(!d.includes('Left on the table'), 'a followed win has nothing on the table');
  assert.ok(!d.includes('Your exit'), 'and no exit P&L was measured');
});

test('cardDetail names the one teaching for every resolved verdict', () => {
  for (const [outcome, trade, expect] of [
    [WON, { taken: false }, 'the skip, not the plan'],
    [WON, { taken: true, exitedEarly: true }, 'the entry was right'],
    [WON, { taken: true, heldToTarget: true }, 'behaviour to repeat'],
    [LOST, { taken: false }, 'a skip that saved money'],
    [LOST, { taken: true, exitedEarly: true }, 'unplanned cut'],
    [LOST, { taken: true, heldToTarget: true }, 'the plan lost honestly'],
  ]) {
    const d = SV.cardDetail(SV.verdictFor(outcome, trade));
    assert.ok(d.toLowerCase().includes(expect), d + ' should teach: ' + expect);
  }
});

test('cardDetail states the advisory boundary on every card', () => {
  const d = SV.cardDetail(SV.verdictFor(WON, { taken: false }));
  assert.ok(d.includes('Advisory only'), 'the card must say it cannot act');
});
