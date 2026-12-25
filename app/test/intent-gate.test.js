'use strict';
// ── Tests for intent-gate.js ─────────────────────────────────────────────────

const assert = require('node:assert');
const { defaultIntent, isSatisfied, answer, checkSizeMatch } = require('../intent-gate');

// ── isSatisfied ───────────────────────────────────────────────────────────────

{
  assert.strictEqual(isSatisfied(defaultIntent()), false, 'empty = not satisfied');
  console.log('PASS: empty intent not satisfied');
}

{
  const partial = { setup: 'engulf', invalidation: null, sizeReason: null, consistentWithPlan: null };
  assert.strictEqual(isSatisfied(partial), false);
  console.log('PASS: partial intent not satisfied');
}

{
  const full = { setup: 'engulf', invalidation: 'break below 21280', sizeReason: 'committed size', consistentWithPlan: 'yes' };
  assert.strictEqual(isSatisfied(full), true);
  console.log('PASS: full intent satisfied');
}

// ── answer ────────────────────────────────────────────────────────────────────

// setup
{
  const r = answer(defaultIntent(), 'setup', '');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'Select a setup');
  console.log('PASS: empty setup rejected');
}
{
  const r = answer(defaultIntent(), 'setup', 'engulf');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.intent.setup, 'engulf');
  assert.strictEqual(r.unlocked, false);
  console.log('PASS: setup accepted');
}

// invalidation (min 10 chars)
{
  const r = answer(defaultIntent(), 'invalidation', 'break');
  assert.strictEqual(r.ok, false);
  assert(r.reason.includes('10 characters'));
  console.log('PASS: short invalidation rejected');
}
{
  const r = answer(defaultIntent(), 'invalidation', 'break below 21280 level');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.intent.invalidation, 'break below 21280 level');
  console.log('PASS: valid invalidation accepted');
}

// sizeReason (min 5 chars)
{
  const r = answer(defaultIntent(), 'sizeReason', 'x');
  assert.strictEqual(r.ok, false);
  console.log('PASS: short sizeReason rejected');
}
{
  const r = answer(defaultIntent(), 'sizeReason', 'committed size 2');
  assert.strictEqual(r.ok, true);
  console.log('PASS: valid sizeReason accepted');
}

// consistentWithPlan (yes/no only, unlocks when all 4 answered)
{
  const partial = { setup: 'engulf', invalidation: 'break below 21280', sizeReason: 'committed 2', consistentWithPlan: null };
  const r = answer(partial, 'consistentWithPlan', 'maybe');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'Answer yes or no');
  console.log('PASS: non-yes/no rejected');
}
{
  const full = { setup: 'engulf', invalidation: 'break below 21280', sizeReason: 'committed 2', consistentWithPlan: null };
  const r = answer(full, 'consistentWithPlan', 'yes');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.intent.consistentWithPlan, 'yes');
  assert.strictEqual(r.unlocked, true, 'all 4 answered = gate unlocked');
  console.log('PASS: all 4 answered unlocks gate');
}

// Unknown question
{
  const r = answer(defaultIntent(), 'unknown', 'value');
  assert.strictEqual(r.ok, false);
  assert(r.reason.includes('Unknown question'));
  console.log('PASS: unknown question rejected');
}

// ── checkSizeMatch ────────────────────────────────────────────────────────────

{
  const r = checkSizeMatch({}, {}, 4);
  assert.strictEqual(r.ok, true);
  console.log('PASS: no commitment = any size ok');
}

{
  const sc = { size: 2 };
  const r = checkSizeMatch({}, sc, 2);
  assert.strictEqual(r.ok, true);
  console.log('PASS: within commitment = ok');
}

{
  const sc = { size: 2 };
  const r = checkSizeMatch({}, sc, 4);
  assert.strictEqual(r.ok, false);
  assert(r.reason.includes('exceeds'));
  console.log('PASS: over commitment = blocked');
}

console.log('\nAll intent-gate tests passed.');
