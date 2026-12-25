'use strict';
// ── Tests for feature-flags.js ───────────────────────────────────────────────

const assert = require('node:assert');

// ═══════════════════════════════════════════════════════════════════════════════
// Use a shared require, but reset via exported _reset()
// ═══════════════════════════════════════════════════════════════════════════════

const flags = require('../feature-flags');

// DEFAULT STATE — empty cache = everything enabled
{
  flags._reset();
  assert.strictEqual(flags.isEnabled('postLossGate'), true, 'defaults to enabled');
  assert.strictEqual(flags.isEnabled('nonexistent'), true, 'unknown defaults to enabled');
  console.log('PASS: all features default to enabled when cache is empty');
}

// GLOBAL ON — enabled in all tiers = on
{
  flags._reset();
  flags.cache.postLossGate = { standard: true, pro: true, elite: true };
  assert.strictEqual(flags.isEnabled('postLossGate'), true, 'all tiers on = enabled');
  console.log('PASS: enabled in all tiers = globally on');
}

// PARTIAL ON — enabled in at least one tier = on (desktop behavior)
{
  flags._reset();
  flags.cache.postLossGate = { standard: false, pro: true, elite: true };
  assert.strictEqual(flags.isEnabled('postLossGate'), true, 'pro/elite on = globally on');
  console.log('PASS: enabled in any tier = globally on for desktop');
}

// GLOBAL OFF — disabled in all tiers = off
{
  flags._reset();
  flags.cache.postLossGate = { standard: false, pro: false, elite: false };
  assert.strictEqual(flags.isEnabled('postLossGate'), false, 'all tiers off = disabled');
  console.log('PASS: disabled in all tiers = globally off');
}

// SNAPSHOT
{
  flags._reset();
  flags.cache.postLossGate = { standard: true, pro: false, elite: false };
  const snap = flags.snapshot();
  assert.ok(snap.postLossGate, 'snapshot has postLossGate');
  assert.strictEqual(snap.postLossGate.standard, true);
  snap.postLossGate.standard = false;
  assert.strictEqual(flags.cache.postLossGate.standard, true, 'snapshot is deep copy');
  console.log('PASS: snapshot returns deep copy');
}

// REFRESH (graceful failure without Supabase)
{
  flags._reset();
  process.env.SUPABASE_URL = 'http://localhost:9999';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
  flags.refresh(() => {});
  // Network will fail, cache stays empty — no crash
  assert.strictEqual(typeof flags.cache, 'object', 'cache is still an object after failed refresh');
  assert.strictEqual(Object.keys(flags.cache).length, 0, 'cache stays empty after failed refresh');
  console.log('PASS: refresh handles failed network gracefully');
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
}

// START AUTO REFRESH
{
  flags._reset();
  assert.doesNotThrow(() => flags.startAutoRefresh(), 'startAutoRefresh does not throw');
  console.log('PASS: startAutoRefresh does not throw');
}

// UNKNOWN FEATURE — defaults to enabled even with cache present
{
  flags._reset();
  flags.cache.postLossGate = { standard: true, pro: true, elite: true };
  assert.strictEqual(flags.isEnabled('ghostFeature'), true, 'unknown defaults to enabled');
  console.log('PASS: unknown feature defaults to enabled');
}

console.log('\nAll feature-flags tests passed.');
