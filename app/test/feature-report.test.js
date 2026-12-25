'use strict';
// ── Tests for feature-report.js ──────────────────────────────────────────────
// Tests the createReporter factory without starting intervals.

const assert = require('node:assert');
const path = require('path');
const os = require('os');
const { createReporter, features } = require('../feature-report');

const TMP = os.tmpdir();
const reporter = createReporter({
  dataDir: TMP,
  fetchImpl: function () { return Promise.resolve({ ok: true }); },
  version: function () { return 'test'; },
});

const saved = JSON.parse(JSON.stringify(features));
function reset() {
  for (const k of Object.keys(saved)) {
    features[k].enabled = saved[k].enabled;
    features[k].lastFired = saved[k].lastFired;
    features[k].fireCount = saved[k].fireCount;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// REGISTRY
// ═══════════════════════════════════════════════════════════════════════════════

{
  const expected = [
    'postLossGate', 'sizeCommitment', 'sessionArc', 'accountabilityLock',
    'biasHardBlock', 'intentGate', 'lessonLoop', 'weeklyStory',
    'preSessionBrief', 'sessionRituals', 'newsBlackout', 'carryRisk',
    'profitFloor', 'violationAccumulator', 'hardStop', 'manualTradeGuard',
    'sessionCommitment',
  ];
  for (const name of expected) {
    assert.ok(features[name], 'missing feature: ' + name);
    assert.strictEqual(typeof features[name].enabled, 'boolean');
    assert.strictEqual(typeof features[name].lastFired, 'number');
    assert.strictEqual(typeof features[name].fireCount, 'number');
  }
  console.log('PASS: all 17 features exist in registry');
}

// ═══════════════════════════════════════════════════════════════════════════════
// DEFAULT STATE
// ═══════════════════════════════════════════════════════════════════════════════

{
  for (const [k, v] of Object.entries(features)) {
    assert.strictEqual(v.enabled, true, k + ' should start enabled');
    assert.strictEqual(v.fireCount, 0, k + ' should start at 0 fires');
    assert.strictEqual(v.lastFired, 0, k + ' should start at 0 timestamp');
  }
  console.log('PASS: all features start enabled with zero fires');
}

// ═══════════════════════════════════════════════════════════════════════════════
// onFire
// ═══════════════════════════════════════════════════════════════════════════════

{
  reset();
  const before = Date.now();
  reporter.onFire('postLossGate');
  const after = Date.now();
  const f = features.postLossGate;
  assert.strictEqual(f.fireCount, 1);
  assert.ok(f.lastFired >= before, 'lastFired >= before');
  assert.ok(f.lastFired <= after, 'lastFired <= after');
  console.log('PASS: onFire increments count and updates timestamp');
}

{
  reset();
  reporter.onFire('postLossGate');
  reporter.onFire('postLossGate');
  reporter.onFire('postLossGate');
  assert.strictEqual(features.postLossGate.fireCount, 3);
  console.log('PASS: onFire increments on repeated calls');
}

{
  reset();
  assert.doesNotThrow(() => reporter.onFire('nonexistentFeature'));
  console.log('PASS: onFire with unknown name is a no-op');
}

{
  reset();
  reporter.onFire('biasHardBlock');
  reporter.onFire('intentGate');
  assert.strictEqual(features.biasHardBlock.fireCount, 1);
  assert.strictEqual(features.intentGate.fireCount, 1);
  assert.strictEqual(features.postLossGate.fireCount, 0);
  console.log('PASS: onFire only affects the named feature');
}

// ═══════════════════════════════════════════════════════════════════════════════
// setEnabled
// ═══════════════════════════════════════════════════════════════════════════════

{
  reset();
  reporter.setEnabled('postLossGate', false);
  assert.strictEqual(features.postLossGate.enabled, false);
  reporter.setEnabled('postLossGate', true);
  assert.strictEqual(features.postLossGate.enabled, true);
  console.log('PASS: setEnabled toggles enabled flag');
}

{
  reset();
  reporter.setEnabled('sizeCommitment', false);
  assert.strictEqual(features.sizeCommitment.enabled, false);
  reporter.setEnabled('sizeCommitment', 0);
  assert.strictEqual(features.sizeCommitment.enabled, false);
  reporter.setEnabled('sizeCommitment', '');
  assert.strictEqual(features.sizeCommitment.enabled, false);
  console.log('PASS: setEnabled treats falsy values as disabled');
}

{
  reset();
  assert.doesNotThrow(() => reporter.setEnabled('ghostFeature', false));
  console.log('PASS: setEnabled with unknown name is a no-op');
}

// ═══════════════════════════════════════════════════════════════════════════════
// snapshot
// ═══════════════════════════════════════════════════════════════════════════════

{
  reset();
  reporter.onFire('intentGate');
  reporter.onFire('intentGate');
  reporter.setEnabled('biasHardBlock', false);

  const snap = reporter.snapshot();
  assert.ok(snap.intentGate, 'snapshot should have intentGate');
  assert.strictEqual(snap.intentGate.fireCount, 2);
  assert.strictEqual(snap.intentGate.enabled, true);
  assert.strictEqual(snap.biasHardBlock.enabled, false);
  assert.strictEqual(snap.postLossGate.fireCount, 0);

  for (const [k, v] of Object.entries(snap)) {
    const keys = Object.keys(v);
    assert.strictEqual(keys.length, 3, k + ' should have exactly 3 keys, got: ' + keys.join(','));
    assert.ok('enabled' in v, k + ' missing enabled');
    assert.ok('lastFired' in v, k + ' missing lastFired');
    assert.ok('fireCount' in v, k + ' missing fireCount');
  }
  console.log('PASS: snapshot returns correct shape with all 17 features');
}

// ═══════════════════════════════════════════════════════════════════════════════
// INTEGRATION
// ═══════════════════════════════════════════════════════════════════════════════

{
  reset();
  reporter.setEnabled('weeklyStory', false);
  reporter.onFire('postLossGate');
  reporter.onFire('postLossGate');
  reporter.onFire('lessonLoop');
  reporter.onFire('sessionArc');

  const snap = reporter.snapshot();
  assert.strictEqual(snap.weeklyStory.enabled, false, 'weeklyStory should be disabled');
  assert.strictEqual(snap.postLossGate.fireCount, 2);
  assert.strictEqual(snap.lessonLoop.fireCount, 1);
  assert.strictEqual(snap.sessionArc.fireCount, 1);
  assert.strictEqual(snap.sizeCommitment.fireCount, 0, 'sizeCommitment should not have fired');

  const now = Date.now();
  for (const [k, v] of Object.entries(snap)) {
    if (v.fireCount > 0) {
      assert.ok(v.lastFired > 0, k + ' lastFired should be set');
      assert.ok(v.lastFired <= now + 1000, k + ' lastFired should be recent');
    }
  }
  console.log('PASS: integration — onFire + setEnabled + snapshot work together');
}

// ═══════════════════════════════════════════════════════════════════════════════
// FEATURE COUNT
// ═══════════════════════════════════════════════════════════════════════════════

{
  const count = Object.keys(features).length;
  assert.strictEqual(count, 17, 'should have exactly 17 features, got ' + count);
  console.log('PASS: exactly 17 features in registry');
}

// ═══════════════════════════════════════════════════════════════════════════════
// sanitize shape
// ═══════════════════════════════════════════════════════════════════════════════

{
  reset();
  reporter.onFire('profitFloor');
  const snap = reporter.snapshot();
  for (const [k, v] of Object.entries(snap)) {
    assert.strictEqual(Object.keys(v).length, 3, k + ' has extra keys');
  }
  console.log('PASS: snapshot entries have exactly 3 keys each');
}
