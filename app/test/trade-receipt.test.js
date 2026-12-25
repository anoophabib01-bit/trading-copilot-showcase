'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const tr = require('../trade-receipt');

const rules = { style: 'standard', sizeCap: 4, tradesPerDay: 5, tradesPerSession: 3, perTradeMaxLoss: 100, maxHoldSeconds: 1800, cooldownMinutes: 15, cooldownAfterLossOnly: false, dayStop: { eval: 400 } };
// 3 Nov 10:34–10:37 IST, outside the window, no stop, added 6.5 points against.
const nov3 = { t: 1793682281000, x: 1793682468000, side: 'SHORT', size: 2, pnl: -36, hold: 187, symbol: 'MNQZ6', style: 'standard', flags: ['out-of-window', 'no-stop', 'added-to-loser'], stopWorked: false, addedToLoser: true };

const check = (r, id) => r.checks.find((c) => c.id === id);

test('the 3 Nov trade fails window, stop and add-to-loser, and passes size and hold', () => {
  const r = tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [] });
  assert.equal(check(r, 'window').ok, false);
  assert.equal(check(r, 'stop').ok, false);
  assert.equal(check(r, 'addedToLoser').ok, false);
  assert.equal(check(r, 'size').ok, true);
  assert.equal(check(r, 'hold').ok, true);
  assert.equal(check(r, 'tradesDay').ok, true);
  assert.equal(r.pnl, -36);
  assert.equal(r.headline, 'SHORT 2 MNQ · −$36 · 3m 07s');
});

test('the suggested plan targets the worst failed check, as an if-then plan', () => {
  const r = tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [] });
  assert.equal(r.suggestedPlan.checkId, 'stop');
  assert.match(r.suggestedPlan.text, /^IF .+, THEN .+\.$/);
  assert.ok(r.planOptions.length >= 2);
});

test('an unknown stop is shown as unknown, never as a pass', () => {
  const row = Object.assign({}, nov3, { stopWorked: undefined, flags: [] });
  assert.equal(check(tr.buildReceipt({ row, rules, dayRows: [row], sessionRows: [] }), 'stop').ok, null);
});

test('a trade over the day count fails it', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((i) => Object.assign({}, nov3, { t: nov3.t + i * 1e6, x: nov3.x + i * 1e6, flags: [] }));
  assert.equal(check(tr.buildReceipt({ row: rows[5], rules, dayRows: rows, sessionRows: [] }), 'tradesDay').ok, false);
});

test('a re-entry inside the break fails the break check', () => {
  const first = Object.assign({}, nov3, { flags: [] });
  const second = Object.assign({}, nov3, { t: nov3.x + 5 * 60e3, x: nov3.x + 8 * 60e3, flags: [] });
  assert.equal(check(tr.buildReceipt({ row: second, rules, dayRows: [first, second], sessionRows: [] }), 'break').ok, false);
});

test('unknown P&L says so instead of showing zero', () => {
  const row = Object.assign({}, nov3, { pnl: null, pnlUnknown: true });
  const r = tr.buildReceipt({ row, rules, dayRows: [row], sessionRows: [] });
  assert.equal(r.pnl, null);
  assert.match(r.headline, /P&L not read yet/);
  assert.equal(check(r, 'perTradeStop').ok, null);
});

test('the last committed plan is graded against this trade', () => {
  const plans = [{ id: 'p1', checkId: 'window', text: 'IF it is before 7 PM, THEN MNQ stays closed.', committedAt: nov3.t - 3600e3 }];
  const r = tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [], plans });
  assert.equal(r.lastPlan.id, 'p1');
  assert.equal(r.lastPlan.held, false);
});

test('a plan committed after the trade is not graded on it', () => {
  const plans = [{ id: 'p2', checkId: 'window', text: 'x', committedAt: nov3.x + 1000 }];
  assert.equal(tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [], plans }).lastPlan, null);
});

test('kept-plans record counts held plans', () => {
  const graded = [{ held: true }, { held: false }, { held: true }, { held: null }];
  assert.deepEqual(tr.keptRecord(graded), { kept: 2, of: 3 });
});

test('a clean trade has no suggested plan', () => {
  const row = { t: 1, x: 61000, side: 'LONG', size: 1, pnl: 20, hold: 60, symbol: 'MNQZ6', flags: [], stopWorked: true, addedToLoser: false };
  const r = tr.buildReceipt({ row, rules, dayRows: [row], sessionRows: [row] });
  assert.equal(r.suggestedPlan, null);
  assert.ok(r.checks.every((c) => c.ok !== false));
});

test('the receipt carries the grade the day rollup gave the row, so one grading serves every screen', () => {
  const r = tr.buildReceipt({ row: Object.assign({}, nov3, { g: 'C' }), rules, dayRows: [nov3], sessionRows: [], plans: [] });
  assert.equal(r.grade, 'C');
  assert.equal(tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [], plans: [] }).grade, null, 'an ungraded row has no grade');
});

test('the receipt keeps the per-trade limit it was graded on', () => {
  const r = tr.buildReceipt({ row: nov3, rules, dayRows: [nov3], sessionRows: [], plans: [] });
  assert.deepEqual(r.limits, { perTradeMaxLoss: 100 });
});
