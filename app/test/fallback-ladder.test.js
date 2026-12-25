'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../fallback-ladder');

const C = L.DEFAULTS;

test('nominal inputs run', () => {
  const d = L.rungFor({ jev: { available: true, consecutiveFailures: 0 }, data: { barAgeMs: 1000, quoteAgeMs: 1000 } }, C);
  assert.equal(d.rung, 'RUN');
  assert.equal(d.actions.allowBattery, true);
  assert.equal(d.actions.emitJudgments, true);
});

test('an empty input never throws and does not invent a problem', () => {
  const d = L.rungFor({}, C);
  assert.ok(L.RUNGS.includes(d.rung));
  assert.equal(d.rung, 'RUN'); // absence of evidence is not evidence of an outage
  assert.ok(d.actions);
});

test('a spent day stop kills the loop even with everything else healthy', () => {
  const d = L.rungFor({
    jev: { available: true }, data: { barAgeMs: 0, quoteAgeMs: 0 },
    risk: { dayLossUsd: 400, dayStopUsd: 400 },
  }, C);
  assert.equal(d.rung, 'KILL');
  assert.equal(d.actions.runLoop, false);
  assert.equal(d.actions.allowBattery, false);
  assert.match(d.reason, /day stop/);
});

test('KILL outranks a dead model, and a halt outranks a hard breach', () => {
  assert.equal(L.rungFor({ jev: { available: false }, risk: { breach: 'hard' } }, C).rung, 'KILL');
  assert.equal(L.rungFor({ jev: { available: false }, risk: { halted: true } }, C).rung, 'KILL');
});

test('a missing day stop is ABSENT, not a zero-dollar ceiling', () => {
  // The autonomy-modes trap: Number(null) is 0, and a $0 ceiling would kill
  // every session. A day loss with no configured stop must not reach KILL.
  assert.notEqual(L.rungFor({ jev: { available: true }, risk: { dayLossUsd: 500, dayStopUsd: null } }, C).rung, 'KILL');
  assert.notEqual(L.rungFor({ jev: { available: true }, risk: { dayLossUsd: 500, dayStopUsd: '' } }, C).rung, 'KILL');
  assert.notEqual(L.rungFor({ jev: { available: true }, risk: { dayLossUsd: 500 } }, C).rung, 'KILL');
});

test('Jev down is RULES_ONLY, and the deterministic loop keeps running', () => {
  const d = L.rungFor({ jev: { available: false, reason: 'HTTP 429' }, data: { barAgeMs: 0 } }, C);
  assert.equal(d.rung, 'RULES_ONLY');
  assert.equal(d.actions.allowBattery, false);
  assert.equal(d.actions.requireDeterministicOnly, true);
  assert.equal(d.actions.runLoop, true);
  assert.match(d.reason, /429/);
});

test('repeated failures reach RULES_ONLY at the limit, not before', () => {
  assert.equal(L.rungFor({ jev: { consecutiveFailures: 2 } }, C).rung, 'REDUCE');
  assert.equal(L.rungFor({ jev: { consecutiveFailures: 3 } }, C).rung, 'RULES_ONLY');
});

test('RULES_ONLY outranks staleness — the durable condition owns the label', () => {
  assert.equal(L.rungFor({ jev: { available: false }, data: { barAgeMs: 99 * 60 * 1000 } }, C).rung, 'RULES_ONLY');
});

test('a stale bar holds', () => {
  const d = L.rungFor({ jev: { available: true }, data: { barAgeMs: C.staleBarMs + 1, quoteAgeMs: 0 } }, C);
  assert.equal(d.rung, 'HOLD');
  assert.equal(d.actions.allowBattery, false);
  assert.equal(d.actions.emitJudgments, false);
  assert.match(d.reason, /bar is/);
});

test('a stale quote holds even when the bar is fresh', () => {
  assert.equal(L.rungFor({ jev: { available: true }, data: { barAgeMs: 0, quoteAgeMs: C.staleQuoteMs + 1 } }, C).rung, 'HOLD');
});

test('outside the session window holds', () => {
  const d = L.rungFor({ session: { inWindow: false } }, C);
  assert.equal(d.rung, 'HOLD');
  assert.match(d.reason, /session window/);
});

test('80% into the day stop reduces but does not kill', () => {
  const d = L.rungFor({ jev: { available: true }, risk: { dayLossUsd: 320, dayStopUsd: 400 } }, C);
  assert.equal(d.rung, 'REDUCE');
  assert.equal(d.actions.allowBattery, true);
  assert.equal(d.actions.allowEscalation, false);
  assert.equal(d.actions.reduceQuestions, true);
});

test('a single failure or a slow call is REDUCE, not RUN', () => {
  assert.equal(L.rungFor({ jev: { consecutiveFailures: 1 } }, C).rung, 'REDUCE');
  assert.equal(L.rungFor({ jev: { available: true, lastLatencyMs: 9000 } }, C).rung, 'REDUCE');
});

test('near the close reduces', () => {
  assert.equal(L.rungFor({ jev: { available: true }, session: { minutesToClose: 5 } }, C).rung, 'REDUCE');
});

test('silence alone is not an outage — the caller must say a call was due', () => {
  assert.equal(L.rungFor({ jev: { available: true, lastOkAgoMs: 6 * 60 * 60 * 1000 } }, C).rung, 'RUN');
  assert.equal(L.rungFor({ jev: { available: true, lastOkAgoMs: 6 * 60 * 60 * 1000, expected: true } }, C).rung, 'RULES_ONLY');
});

test('every rung has a full actions table', () => {
  for (const r of L.RUNGS) {
    const a = L.actionsFor(r);
    for (const k of ['runLoop', 'allowBattery', 'allowUseJudgment', 'requireDeterministicOnly', 'allowEscalation', 'reduceQuestions', 'emitJudgments']) {
      assert.equal(typeof a[k], 'boolean', r + '.' + k);
    }
  }
});

test('no rung below RUN permits judgment or spend when the model is down', () => {
  for (const r of ['HOLD', 'RULES_ONLY', 'KILL']) {
    assert.equal(L.actionsFor(r).allowUseJudgment, false, r);
    assert.equal(L.actionsFor(r).allowBattery, false, r);
  }
});

test('worseOf and isAtLeast order by severity, not by position', () => {
  assert.equal(L.worseOf('RUN', 'HOLD'), 'HOLD');
  assert.equal(L.worseOf('KILL', 'REDUCE'), 'KILL');
  assert.equal(L.isAtLeast('RULES_ONLY', 'HOLD'), true);
  assert.equal(L.isAtLeast('REDUCE', 'HOLD'), false);
});

test('ladderSettings reads rules.json and survives junk', () => {
  assert.equal(L.ladderSettings({}).jevFailureLimit, C.jevFailureLimit);
  assert.equal(L.ladderSettings({ typesafe: { ladder: { jevFailureLimit: 5 } } }).jevFailureLimit, 5);
  assert.equal(L.ladderSettings({ typesafe: { ladder: { jevFailureLimit: 'soon' } } }).jevFailureLimit, C.jevFailureLimit);
  assert.equal(L.ladderSettings({ typesafe: { ladder: { softBreachPct: 3 } } }).softBreachPct, C.softBreachPct);
  assert.equal(L.ladderSettings({ typesafe: { ladder: { enabled: false } } }).enabled, false);
});

test('describe is chat-safe: no percentages', () => {
  const s = L.describe(L.rungFor({ jev: { available: false } }, C));
  assert.match(s, /RULES ONLY/);
  assert.ok(!/%/.test(s));
});

test('a ledger row carries the snapshot so a past rung can be re-derived', () => {
  const d = L.rungFor({ jev: { available: true }, risk: { dayLossUsd: 100, dayStopUsd: 400 } }, C);
  const row = L.ladderRow(d, { ts: '2026-09-22T00:00:00.000Z', day: '2026-09-22', trigger: 'phase_transition', source: 'test' });
  assert.equal(row.phase, 'ladder');
  assert.equal(row.rung, d.rung);
  assert.equal(row.snapshot.dayStopUsd, 400);
  assert.equal(row.trigger, 'phase_transition');
});
