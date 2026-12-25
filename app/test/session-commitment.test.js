'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { promptTemplate, isEnforced, gradeCommitment, ruleOptions } = require('../session-commitment.js');

test('promptTemplate returns the three-field shape', () => {
  const p = promptTemplate();
  assert.equal(p.maxTrades, null);
  assert.equal(p.maxLoss, null);
  assert.equal(p.oneRule, null);
  assert.equal(p.setAt, null);
  assert.equal(p.graded, null);
});

test('isEnforced: no commitment means no block', () => {
  const r = isEnforced(null, {}, { tradeCount: 5 });
  assert.equal(r.blocked, false);
});

test('isEnforced: below the committed trade count — not blocked', () => {
  const c = { maxTrades: 3 };
  const r = isEnforced(c, {}, { tradeCount: 2 });
  assert.equal(r.blocked, false);
});

test('isEnforced: at the committed trade count — blocked', () => {
  const c = { maxTrades: 3 };
  const r = isEnforced(c, {}, { tradeCount: 3 });
  assert.equal(r.blocked, true);
  assert.match(r.reason, /Committed to 3/);
});

test('isEnforced: over the committed trade count — blocked', () => {
  const c = { maxTrades: 3 };
  const r = isEnforced(c, {}, { tradeCount: 5 });
  assert.equal(r.blocked, true);
});

test('isEnforced: missing maxTrades in commitment — not blocked', () => {
  const c = { maxLoss: 200 };
  const r = isEnforced(c, {}, { tradeCount: 10 });
  assert.equal(r.blocked, false);
});

test('gradeCommitment: no commitment — null', () => {
  assert.equal(gradeCommitment(null, { tradeCount: 3, dayPnl: -100 }), null);
});

test('gradeCommitment: kept when under trade count and under loss', () => {
  const c = { maxTrades: 5, maxLoss: 300, setAt: Date.now() };
  const g = gradeCommitment(c, { tradeCount: 3, dayPnl: -50, ruleKept: true });
  assert.equal(g.kept, true);
});

test('gradeCommitment: broken when trade count exceeded', () => {
  const c = { maxTrades: 3, maxLoss: 300, setAt: Date.now() };
  const g = gradeCommitment(c, { tradeCount: 5, dayPnl: -50, ruleKept: true });
  assert.equal(g.kept, false);
  assert.equal(g.details.maxTrades, false);
});

test('gradeCommitment: broken when loss exceeded', () => {
  const c = { maxTrades: 5, maxLoss: 200, setAt: Date.now() };
  const g = gradeCommitment(c, { tradeCount: 3, dayPnl: -300, ruleKept: true });
  assert.equal(g.kept, false);
  assert.equal(g.details.maxLoss, false);
});

test('gradeCommitment: partial grade when only one field broken', () => {
  const c = { maxTrades: 5, maxLoss: 200, setAt: Date.now() };
  const g = gradeCommitment(c, { tradeCount: 6, dayPnl: -100, ruleKept: true });
  assert.equal(g.kept, false);
  assert.equal(g.details.maxTrades, false);
  assert.equal(g.details.maxLoss, true);
});

test('ruleOptions returns the five choices', () => {
  const opts = ruleOptions();
  assert.equal(opts.length, 5);
  assert.equal(opts[0].id, 'no_add_to_loser');
  assert.equal(opts[4].id, 'max_3_trades');
});
