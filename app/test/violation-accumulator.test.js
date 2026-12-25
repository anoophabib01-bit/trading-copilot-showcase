'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  record, count, consecutiveLosses, hardenedRules, summary, loadState, saveState, WINDOW_DAYS,
} = require('../violation-accumulator.js');

function daysAgo(n) { return Date.now() - n * 24 * 60 * 60 * 1000; }

test('loadState returns an object with three counters', () => {
  const s = loadState();
  assert.ok(Array.isArray(s.perTradeStopBreach));
  assert.ok(Array.isArray(s.addedToLoser));
  assert.ok(Array.isArray(s.cooldownBreach));
});

test('record + count: records a breach and returns 1', () => {
  loadState();
  record('perTradeStopBreach');
  assert.equal(count('perTradeStopBreach'), 1);
});

test('record + count: multiple breaches accumulate', () => {
  loadState();
  record('perTradeStopBreach');
  record('perTradeStopBreach');
  record('perTradeStopBreach');
  assert.equal(count('perTradeStopBreach'), 3);
});

test('prune: entries older than 7 days are removed', () => {
  // Use the exported record API to populate, then verify prune removes old entries
  // We test prune indirectly: record an entry, then set its timestamp to 10 days ago
  const acc = require('../violation-accumulator.js');
  // Clear existing state via load
  acc.loadState();
  // Directly manipulate the module's state
  const key = 'violation_accumulator_state';
  acc.state = { perTradeStopBreach: [Date.now() - 10 * 24 * 60 * 60 * 1000], addedToLoser: [], cooldownBreach: [] };
  acc.saveState();
  // reload should prune the old entry
  acc.loadState();
  assert.equal(acc.count('perTradeStopBreach'), 0, 'old entry is pruned on reload');
});

test('consecutiveLosses: counts backwards from the end', () => {
  assert.equal(consecutiveLosses([{ pnl: 100 }, { pnl: -50 }, { pnl: -30 }]), 2);
  assert.equal(consecutiveLosses([{ pnl: 100 }, { pnl: 50 }]), 0);
  assert.equal(consecutiveLosses([]), 0);
  assert.equal(consecutiveLosses([{ pnl: -10 }, { pnl: -20 }, { pnl: -5 }]), 3);
});

test('hardenedRules: 3+ per-trade stop breaches halves the size cap', () => {
  loadState();
  for (let i = 0; i < 3; i++) record('perTradeStopBreach');
  const h = hardenedRules({ sizeCap: 4 }, []);
  assert.equal(h.sizeCap, 2);
  assert.ok(h._sizeCapReason.includes('3'));
});

test('hardenedRules: 5+ per-trade stop breaches sets cap to 1', () => {
  loadState();
  for (let i = 0; i < 5; i++) record('perTradeStopBreach');
  const h = hardenedRules({ sizeCap: 4 }, []);
  assert.equal(h.sizeCap, 1);
});

test('hardenedRules: below threshold does not touch sizeCap', () => {
  loadState();
  record('perTradeStopBreach');
  const h = hardenedRules({ sizeCap: 4 }, []);
  assert.equal(h.sizeCap, undefined);
});

test('hardenedRules: 2 added-to-loser hits triggers cooldown escalation', () => {
  loadState();
  record('addedToLoser');
  record('addedToLoser');
  const h = hardenedRules({}, []);
  assert.equal(h._addedToLoserCooldown, 60);
});

test('hardenedRules: 3 added-to-loser hits triggers freeze', () => {
  loadState();
  record('addedToLoser');
  record('addedToLoser');
  record('addedToLoser');
  const h = hardenedRules({}, []);
  assert.equal(h._addedToLoserFreeze, true);
});

test('hardenedRules: 2 consecutive losses triggers mandatory break', () => {
  loadState();
  const h = hardenedRules({}, [{ pnl: -50 }, { pnl: -30 }]);
  assert.equal(h._mandatoryBreakMins, 30);
});

test('consecutiveLosses: a win between losses does not trigger', () => {
  assert.equal(consecutiveLosses([{ pnl: -50 }, { pnl: 20 }, { pnl: -10 }]), 1);
});

test('hardenedRules: 3 cooldown breaches triggers stand-down', () => {
  loadState();
  record('cooldownBreach');
  record('cooldownBreach');
  record('cooldownBreach');
  const h = hardenedRules({}, []);
  assert.equal(h._cooldownStandDown, true);
});

test('summary returns the current counts', () => {
  loadState();
  record('addedToLoser');
  record('perTradeStopBreach');
  const s = summary();
  assert.equal(s.perTradeStopBreach, 1);
  assert.equal(s.addedToLoser, 1);
  assert.equal(s.cooldownBreach, 0);
  assert.equal(s.windowDays, WINDOW_DAYS);
});

test('different violation types do not interfere', () => {
  loadState();
  record('perTradeStopBreach');
  record('addedToLoser');
  record('cooldownBreach');
  assert.equal(count('perTradeStopBreach'), 1);
  assert.equal(count('addedToLoser'), 1);
  assert.equal(count('cooldownBreach'), 1);
});
