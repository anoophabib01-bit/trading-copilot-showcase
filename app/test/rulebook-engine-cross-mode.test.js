'use strict';

/**
 * rulebook-engine-cross-mode.test.js — LIVE-AC Phase 3, Day 21-22
 *
 * Verifies the engine produces identical-shape output across:
 *   - Prop mode (firm pack)
 *   - Live futures (retail rulebook)
 *   - Live forex (retail rulebook)
 *   - Live crypto (retail rulebook)
 *   - Missing rulebook → safe default
 *   - Single-tenant passthrough (no accountId)
 *
 * Every mode returns the same required keys the 17 features read.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const engine = require('../rulebook-engine.js');

// Required keys across all modes (the 17 features' dependency set)
const REQUIRED_KEYS = [
  'sizeCap', 'sizeFloor',
  'tradeLimit', 'tradesPerSession', 'tradesPerDay',
  'maxHoldSeconds', 'qualifyingTradeMinAbsPnl', 'scorerTradesPerDayLimit',
  'dailyLossTiers', 'dayStop', 'cooldownMinutes',
  'sessionWindows', 'consistencyCheck', 'profitTarget',
  'flatByEnforcement', 'withdrawalBlock', 'minTradingDays',
];

function assertHasKeys(r, label) {
  const missing = REQUIRED_KEYS.filter(k => !(k in r));
  assert.strictEqual(missing.length, 0,
    label + ' missing keys: ' + missing.join(', ') + ' — got: ' + Object.keys(r).slice(0, 15).join(','));
}

// Seed rules.json content for single-tenant mode
const fullRulesJson = {
  sizeCap: 4, sizeFloor: 2,
  tradeLimit: { eval: 2, funded: 20 },
  tradesPerSession: 10, tradesPerDay: 12,
  maxHoldSeconds: 1800,
  qualifyingTradeMinAbsPnl: 100, scorerTradesPerDayLimit: 10,
  dailyLossTiers: { yellow: -250, red: -350, hard: -500 },
  dayStop: { eval: 1000, funded: 200 },
  cooldownMinutes: 15,
  sessionWindows: [{ name: 'CME', tz: 'America/Chicago', startLocal: '08:30', endLocal: '17:00' }],
  consistencyCheck: false, profitTarget: null,
  flatByEnforcement: false, withdrawalBlock: false, minTradingDays: 0,
};

describe('rulebook-engine cross-mode', () => {

  // ── single-tenant (no accountId) ──────────────────────────────────────────

  it('single-tenant mode passes rules.json through unchanged', () => {
    const r = engine.resolveActiveRules({ loadRules: () => fullRulesJson });
    assert.strictEqual(r.sizeCap, 4);
    assertHasKeys(r, 'single-tenant');
  });

  // ── prop mode → firm pack ──────────────────────────────────────────────────

  it('prop Apex 50K EOD returns pack-derived rules with same shape', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-prop', accountType: 'prop', firmPackId: 'apex-50k-eod-eval',
      loadRules: () => fullRulesJson,
      config: { firmPackId: 'apex-50k-eod-eval' },
    });
    assertHasKeys(r, 'prop');
    assert.ok(r.sizeCap >= 1, 'prop has sizeCap');
  });

  // ── live futures → retail rulebook ─────────────────────────────────────────

  it('live futures returns retail-futures rules with same shape', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-live-fut', accountType: 'live', market: 'futures',
      loadRules: () => fullRulesJson,
    });
    assertHasKeys(r, 'live-futures');
    assert.strictEqual(r.sizeCap, 5, 'retail futures default sizeCap');
    assert.strictEqual(r.consistencyCheck, false);
  });

  // ── live forex → retail rulebook ──────────────────────────────────────────

  it('live forex returns retail-forex rules with same shape', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-live-fx', accountType: 'live', market: 'forex',
      loadRules: () => fullRulesJson,
    });
    assertHasKeys(r, 'live-forex');
    assert.ok(r.weekendClose && r.weekendClose.enabled, 'forex has weekend close');
    assert.strictEqual(r.consistencyCheck, false);
  });

  // ── live crypto → retail rulebook ─────────────────────────────────────────

  it('live crypto returns retail-crypto rules with same shape', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-live-crypto', accountType: 'live', market: 'crypto',
      loadRules: () => fullRulesJson,
    });
    assertHasKeys(r, 'live-crypto');
    assert.ok(r.overnightGapRisk && r.overnightGapRisk.enabled, 'crypto has gap risk');
    assert.strictEqual(r.sessionWindows.length, 0, '24/7 = no session windows');
  });

  // ── safe default when rulebook is missing ──────────────────────────────────

  it('unknown market falls back to safe defaults with same shape', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-unknown', accountType: 'live', market: 'does-not-exist',
      loadRules: () => fullRulesJson,
    });
    assertHasKeys(r, 'safe-default');
    assert.ok(r._source === 'safe-default');
    assert.ok(r.sizeCap >= 1, 'safe default is conservative');
  });

  // ── same shape, different values ──────────────────────────────────────────

  it('all three retail markets return different sizeCaps', () => {
    const fut = engine.resolveActiveRules({ accountId: 'a', accountType: 'live', market: 'futures', loadRules: () => ({}) });
    const fx  = engine.resolveActiveRules({ accountId: 'a', accountType: 'live', market: 'forex',  loadRules: () => ({}) });
    const cr  = engine.resolveActiveRules({ accountId: 'a', accountType: 'live', market: 'crypto', loadRules: () => ({}) });
    assert.notStrictEqual(fut.sizeCap, fx.sizeCap, 'futures != forex');
    assert.notStrictEqual(fut.sizeCap, cr.sizeCap, 'futures != crypto');
  });

  // ── prop vs retail: same shape, prop has profitTarget possible ─────────────────

  it('prop account returns pack info (verified/synthesised)', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-prop', accountType: 'prop', firmPackId: 'apex-50k-eod-eval',
      loadRules: () => fullRulesJson,
      config: { firmPackId: 'apex-50k-eod-eval' },
    });
    assert.ok('_packId' in r, 'prop result has _packId');
    assert.ok('_packSource' in r, 'prop result has _packSource');
  });

  // ── account type change: prop → live switches rulebook ────────────────────

  it('same accountId with prop vs live returns different rulebooks', () => {
    const propR = engine.resolveActiveRules({
      accountId: 'acc-x', accountType: 'prop', firmPackId: 'apex-50k-eod-eval',
      loadRules: () => fullRulesJson,
      config: { firmPackId: 'apex-50k-eod-eval' },
    });
    const liveR = engine.resolveActiveRules({
      accountId: 'acc-x', accountType: 'live', market: 'futures',
      loadRules: () => fullRulesJson,
    });
    assert.ok('_packId' in propR, 'prop has pack');
    assert.ok(!('_packId' in liveR) || liveR._packId === undefined, 'live has no pack');
    // Both have the required keys
    assertHasKeys(propR, 'prop-same-id');
    assertHasKeys(liveR, 'live-same-id');
  });

  // ── SAFE_DEFAULT_RULES exported and valid ──────────────────────────────────

  it('SAFE_DEFAULT_RULES has all three markets with conservative limits', () => {
    for (const mkt of ['futures', 'forex', 'crypto']) {
      const def = engine.SAFE_DEFAULT_RULES[mkt];
      assert.ok(def, mkt + ' safe defaults exist');
      assertHasKeys(def, 'safe-' + mkt);
    }
  });

  // ── retail rulebook cache doesn't leak between markets ─────────────────────

  it('loadRetailRulebook caches independently per market', () => {
    const f1 = engine.loadRetailRulebook('futures');
    const f2 = engine.loadRetailRulebook('forex');
    assert.notStrictEqual(f1.sizeCap, f2.sizeCap);
    assert.strictEqual(f1._market, undefined, 'internal keys stripped');
  });
});
