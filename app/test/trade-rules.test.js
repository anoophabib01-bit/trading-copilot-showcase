'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const TR = require('../renderer/design/ui_kits/payoutpartner/trade-rules.js');

const T0 = Date.parse('2026-11-04T08:03:00Z');
const s = (n) => T0 + n * 1000;

test('the same rule firing again updates one row instead of adding lines', () => {
  let r = {};
  for (const [i, usd] of [[60, 638], [65, 602], [70, 692], [75, 1844]]) r = TR.note(r, { rule: 'target', usd }, s(i));
  const rows = TR.rows(r, { size: 12, cap: 4, hasStop: false }, s(80));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tone, 'green');
  assert.equal(rows[0].title, 'Target reached +$638 · now +$1,844');
  assert.equal(rows[0].act, 'Pattern 3: lock it in');
  assert.equal(r.target.count, 4);
});

test('a broken rule says what to do and grows more urgent with time, not with repeats', () => {
  let r = TR.note({}, { rule: 'size', size: 12, cap: 4 }, s(0));
  const early = TR.rows(r, { size: 12, cap: 4 }, s(30))[0];
  assert.equal(early.title, 'Size 12, cap 4');
  assert.equal(early.act, 'Close 8 to get back to 4');
  assert.equal(early.tone, 'amber');
  assert.equal(TR.rows(r, { size: 12, cap: 4 }, s(61))[0].tone, 'red');
});

test('a row clears itself when the trader fixes it, and the time it lasted is kept', () => {
  let r = TR.note({}, { rule: 'stop' }, s(0));
  r = TR.note(r, { rule: 'size', size: 12, cap: 4 }, s(0));
  r = TR.settle(r, { size: 4, cap: 4, hasStop: true }, s(165));
  const rows = TR.rows(r, { size: 4, cap: 4, hasStop: true }, s(170));
  assert.deepEqual(rows.map((x) => [x.rule, x.done, x.tone]), [['size', true, 'done'], ['stop', true, 'done']]);
  assert.equal(rows.find((x) => x.rule === 'stop').title, 'Stop placed');
  assert.equal(rows.find((x) => x.rule === 'size').lasted, 165);
});

test('one escalation per unresolved rule at 3 minutes, never again', () => {
  let r = TR.note({}, { rule: 'stop' }, s(0));
  assert.deepEqual(TR.due(r, { hasStop: false }, s(170)), []);
  assert.deepEqual(TR.due(r, { hasStop: false }, s(181)), ['stop']);
  r = TR.escalated(r, ['stop']);
  assert.deepEqual(TR.due(r, { hasStop: false }, s(400)), []);
  r = TR.settle(r, { hasStop: true }, s(410));
  assert.deepEqual(TR.due(r, { hasStop: true }, s(500)), []);
});

test('a per-trade stop hit stays as a fact; the closed trade gets one summary line', () => {
  let r = TR.note({}, { rule: 'pts', cap: 100 }, s(5));
  r = TR.note(r, { rule: 'size', size: 12, cap: 4 }, s(0));
  r = TR.note(r, { rule: 'stop' }, s(0));
  const row = TR.rows(r, { size: 12, cap: 4, hasStop: false }, s(30)).find((x) => x.rule === 'pts');
  assert.equal(row.title, 'Per-trade stop −$100 was hit');
  assert.equal(row.done, false);
  assert.equal(TR.summary(r, s(182)), '3 rules broken: oversize for 3:02, no stop for 3:02, per-trade stop hit.');
  assert.equal(TR.summary(TR.note({}, { rule: 'target', usd: 50 }, s(0)), s(10)), null, 'a target alone is not a broken rule');
});

test('a rule that comes back after it was fixed opens again', () => {
  let r = TR.note({}, { rule: 'size', size: 6, cap: 4 }, s(0));
  r = TR.settle(r, { size: 4, cap: 4 }, s(20));
  r = TR.note(r, { rule: 'size', size: 8, cap: 4 }, s(40));
  const row = TR.rows(r, { size: 8, cap: 4 }, s(45))[0];
  assert.equal(row.done, false);
  assert.equal(row.act, 'Close 4 to get back to 4');
});

test('an escalated row says so on the card itself, so nothing needs to pop up', () => {
  let r = TR.note({}, { rule: 'stop' }, s(0));
  r = TR.escalated(r, TR.due(r, { hasStop: false }, s(181)));
  const row = TR.rows(r, { hasStop: false }, s(185))[0];
  assert.equal(row.escalated, true);
  assert.equal(row.tone, 'red');
});
