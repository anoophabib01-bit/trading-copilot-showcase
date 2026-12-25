'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const C = require('../core/payout-clock');

const row = (t, pnl, flags) => ({ t, x: t + 60, size: 2, pnl, flags: flags || [] });
const history = (n, make) => { const s = {}; for (let i = 0; i < n; i++) s['2026-09-' + String(i + 1).padStart(2, '0')] = make(i); return s; };

test('a trade held in two accounts counts once', () => {
  const r = C.collectDays([{ '2026-09-01': [row(1, 100)] }, { '2026-09-01': [row(1, 100)] }]);
  assert.strictEqual(r.days[0].you, 100);
  assert.strictEqual(r.days[0].n, 1);
});

test('paper trades are not the record', () => {
  const r = C.collectDays([{ '2026-09-01': [Object.assign(row(1, 500), { __accountKey: 'sl:s5|paper' })] }]);
  assert.strictEqual(r.days.length, 0);
});

test('Rules-you drops only the trades that broke a rule', () => {
  const r = C.collectDays([{ '2026-09-01': [row(1, 50), row(2, -246, ['revenge']), row(3, 20, ['oversize'])] }]);
  assert.deepStrictEqual([r.days[0].you, r.days[0].rules, r.days[0].broken], [-176, 50, 2]);
});

test('a losing record gets no date, never a fake one', () => {
  const c = C.buildClock({ remaining: 3000, stores: [history(12, (i) => [row(i, -50)])] });
  assert.strictEqual(c.you.days, null);
});

test('days come from the trader rate', () => {
  const c = C.buildClock({ remaining: 3000, stores: [history(12, (i) => [row(i, 100)])] });
  assert.strictEqual(c.you.days, 30);
});

test('You and Rules-you separate, and the cost is the gap', () => {
  const c = C.buildClock({ remaining: 3000, stores: [history(12, (i) => [row(i * 10, 100), row(i * 10 + 1, -150, ['revenge'])])] });
  assert.strictEqual(c.you.days, null);
  assert.strictEqual(c.rules.days, 30);
  assert.strictEqual(c.costPerDay, -150);
  assert.strictEqual(c.dollarsPerDay, 100);
});

test('a noisy record shows an open-ended range', () => {
  const c = C.buildClock({ remaining: 3000, stores: [history(12, (i) => [row(i, i % 2 ? 500 : -490)])] });
  assert.strictEqual(c.you.worst, null);
  assert.ok(c.you.best > 0);
});

test('too few days is marked', () => {
  assert.strictEqual(C.buildClock({ remaining: 3000, stores: [history(3, (i) => [row(i, 100)])] }).enough, false);
});

test('target already reached is zero days', () => {
  assert.strictEqual(C.buildClock({ remaining: 0, stores: [history(12, (i) => [row(i, -10)])] }).you.days, 0);
});

test('funded counts qualifying days', () => {
  const c = C.buildClock({ stage: 'FUNDED', funded: { have: 1 }, stores: [history(10, (i) => [row(i, i % 2 ? 200 : 10)])] });
  assert.strictEqual(c.you.days, 8);
  assert.match(c.goal, /4 qualifying/);
});

test('the ledger totals each rule break', () => {
  const c = C.buildClock({ remaining: 100, stores: [{ '2026-09-01': [row(1, -200, ['revenge']), row(2, -100, ['revenge', 'oversize']), row(3, 50)] }] });
  const rev = c.ledger.byFlag.find((b) => b.flag === 'revenge');
  assert.deepStrictEqual([rev.trades, rev.pnl], [2, -300]);
  assert.deepStrictEqual([c.ledger.youTotal, c.ledger.rulesTotal, c.ledger.broken], [-250, 50, 2]);
});

test('a dollar amount prices in days', () => {
  assert.strictEqual(C.daysFor(-246, 28.2), -8.7);
  assert.strictEqual(C.daysFor(100, 0), null);
  assert.strictEqual(C.daysFor(100, null), null);
});
