'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { factOf, dayGrades } = require('../renderer/design/ui_kits/payoutpartner/scorecard-facts.js');

const checks = {
  size: { id: 'size', label: 'Size 5 of 4', ok: false },
  hold: { id: 'hold', label: 'Held 2m 29s (max 15m 00s)', ok: true },
  tradesDay: { id: 'tradesDay', label: 'Trade 4 of 10 today', ok: true },
  tradesSession: { id: 'tradesSession', label: 'Trade 3 of 5 this session', ok: true },
  brk: { id: 'break', label: 'Break before this trade: 1 min (rule 15)', ok: true },
  pts: { id: 'perTradeStop', label: 'Loss within your per-trade stop', ok: false },
  dayStop: { id: 'dayStop', label: 'Day within your day stop', ok: true },
  window: { id: 'window', label: 'Inside your trading window', ok: true },
  stop: { id: 'stop', label: 'Stop working on the account', ok: null },
  add: { id: 'addedToLoser', label: 'Did not add to a loser', ok: true },
};
const r = { pnl: -120, limits: { perTradeMaxLoss: 100 } };
const rules = { perTradeMaxLoss: 100 };

test('each check becomes a short fact, numbers against the limit, not the rule name', () => {
  assert.equal(factOf(checks.size, r, rules), 'Size 5 / 4');
  assert.equal(factOf(checks.hold, r, rules), 'Hold 2:29 / 15:00');
  assert.equal(factOf(checks.tradesDay, r, rules), 'Trade 4 / 10');
  assert.equal(factOf(checks.tradesSession, r, rules), 'Session 3 / 5');
  assert.equal(factOf(checks.brk, r, rules), 'Break 1m / 15');
  assert.equal(factOf(checks.pts, r, rules), 'Loss −$120 / −$100');
  assert.equal(factOf(checks.dayStop, r, rules), 'Day stop');
  assert.equal(factOf(checks.window, r, rules), 'Window');
  assert.equal(factOf(checks.stop, r, rules), 'Stop on');
  assert.equal(factOf(checks.add, r, rules), 'No adding');
});

test('a fact never breaks when the label or the rules are missing', () => {
  assert.equal(factOf({ id: 'size', label: 'Size of', ok: true }, r, {}), 'Size');
  assert.equal(factOf(checks.pts, { pnl: null }, {}), 'Loss ? / ?');
  assert.equal(factOf({ id: 'new-rule', label: 'Something new', ok: true }, r, rules), 'Something new');
});

test('the day reads as one letter per trade, in trade order', () => {
  const list = [{ id: 'r-3', closedAt: 3, grade: 'A' }, { id: 'r-1', closedAt: 1, grade: 'C' }, { id: 'r-2', closedAt: 2, grade: null }];
  assert.equal(dayGrades(list), 'C ? A');
  assert.equal(dayGrades([]), '');
});

test('a check with no numbers keeps its meaning', () => {
  assert.equal(factOf({ id: 'tradesSession', label: 'Not in a session', ok: true }, r, rules), 'No session');
  assert.equal(factOf({ id: 'break', label: 'First trade today', ok: true }, r, rules), 'First trade');
});

test('the loss limit shown is the one the trade was graded on, never today\'s rules', () => {
  assert.equal(factOf(checks.pts, { pnl: -76, limits: { perTradeMaxLoss: 100 } }, { perTradeMaxLoss: 60 }), 'Loss −$76 / −$100');
  assert.equal(factOf(checks.pts, { pnl: -76 }, { perTradeMaxLoss: 60 }), 'Loss −$76', 'an older receipt with no stored limit shows the loss alone');
});

test('a winning trade does not show its profit as a loss', () => {
  assert.equal(factOf(checks.pts, { pnl: 134, limits: { perTradeMaxLoss: 100 } }, {}), 'No loss');
});
