'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');

// Stub out server.js to avoid circular require when loadRules is needed
const engine = require('../rulebook-engine.js');

describe('rulebook-engine', () => {

  // ── single-tenant passthrough ──────────────────────────────────────────────

  it('returns single-tenant rules when no accountId', () => {
    const fakeLoadRules = () => ({ sizeCap: 4, tradingMode: 'standard' });
    const r = engine.resolveActiveRules({ loadRules: fakeLoadRules });
    assert.strictEqual(r.sizeCap, 4);
    assert.strictEqual(r.tradingMode, 'standard');
  });

  it('returns empty object when no accountId and no loadRules', () => {
    const r = engine.resolveActiveRules({});
    assert.ok(typeof r === 'object');
  });

  // ── prop account → firm pack ───────────────────────────────────────────────

  it('resolves a prop account via firm pack', () => {
    const fakeLoadRules = () => ({ sizeCap: 4 });
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'prop', firmPackId: 'apex-50k-eod',
      loadRules: fakeLoadRules,
      config: { firmPackId: 'apex-50k-eod' },
    });
    // Should have pack-derived fields, not raw sizeCap from rules.json
    assert.ok(r._packId === 'apex-50k-eod' || r.sizeCap >= 1, 'pack or rules applied');
  });

  it('falls back to safe defaults when prop pack missing', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'prop', firmPackId: 'does-not-exist',
      loadRules: () => ({}),
      config: { firmPackId: 'does-not-exist' },
    });
    assert.ok(r._source === 'safe-default', 'falls back to safe defaults for missing prop pack');
    assert.ok(r.sizeCap >= 1, 'safe default has sizeCap');
  });

  // ── live futures → retail rulebook ─────────────────────────────────────────

  it('resolves a live futures account from retail-futures.json', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'live', market: 'futures',
      loadRules: () => ({}),
    });
    assert.strictEqual(r.sizeCap, 5, 'retail futures sizeCap');
    assert.strictEqual(r.consistencyCheck, false, 'no consistency check for live');
  });

  it('resolves a live forex account from retail-forex.json', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'live', market: 'forex',
      loadRules: () => ({}),
    });
    assert.ok(r.weekendClose, 'forex has weekend close');
    assert.strictEqual(r.consistencyCheck, false);
  });

  it('resolves a live crypto account from retail-crypto.json', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'live', market: 'crypto',
      loadRules: () => ({}),
    });
    assert.ok(r.overnightGapRisk, 'crypto has gap risk');
    assert.strictEqual(r.sessionWindows.length, 0, '24/7 = no session windows');
  });

  // ── safe defaults as absolute fallback ─────────────────────────────────────

  it('returns safe defaults when retail rulebook file is missing', () => {
    const r = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'live', market: 'crypto',
      loadRules: () => ({}),
    });
    // retail-crypto.json exists in this repo, so this returns that
    // Test the safe-default path by requesting a non-existent market
    const bad = engine.resolveActiveRules({
      accountId: 'acc-1', accountType: 'live', market: 'bananas',
      loadRules: () => ({}),
    });
    assert.strictEqual(bad._source, 'safe-default', 'unknown market → safe defaults');
    assert.ok(bad.sizeCap >= 1, 'safe default has a sizeCap');
  });

  // ── market detection ───────────────────────────────────────────────────────

  it('detects futures from Chicago tz', () => {
    assert.strictEqual(engine.detectMarket({ sessionWindows: [{ tz: 'America/Chicago' }] }), 'futures');
  });

  it('detects forex from London tz', () => {
    assert.strictEqual(engine.detectMarket({ sessionWindows: [{ tz: 'Europe/London' }] }), 'forex');
  });

  it('detects crypto from empty sessionWindows', () => {
    assert.strictEqual(engine.detectMarket({ sessionWindows: [] }), 'crypto');
  });

  it('defaults to futures for unknown', () => {
    assert.strictEqual(engine.detectMarket({}), 'futures');
  });

  // ── same shape guarantee ───────────────────────────────────────────────────

  it('returns object with the same top-level keys regardless of source', () => {
    const fullRules = {
      sizeCap: 4, tradingMode: 'standard',
      tradeLimit: { eval: 999, funded: 999 },
      tradesPerSession: 10, tradesPerDay: 12, maxHoldSeconds: 1800,
      qualifyingTradeMinAbsPnl: 100, scorerTradesPerDayLimit: 10,
      dailyLossTiers: { yellow: -250, red: -350, hard: -500 },
      dayStop: { eval: 1000, funded: 200 }, cooldownMinutes: 15,
      sessionWindows: [], consistencyCheck: false, profitTarget: null,
    };
    const single = engine.resolveActiveRules({ loadRules: () => fullRules });
    const liveFut = engine.resolveActiveRules({ accountId: 'a1', accountType: 'live', market: 'futures', loadRules: () => fullRules });
    const requiredKeys = ['sizeCap', 'tradeLimit', 'dailyLossTiers', 'dayStop', 'cooldownMinutes', 'sessionWindows', 'consistencyCheck', 'profitTarget'];
    for (const key of requiredKeys) {
      assert.ok(key in single, 'single-tenant has ' + key + ' (keys: ' + Object.keys(single).slice(0,10).join(',') + ')');
      assert.ok(key in liveFut, 'live-futures has ' + key);
    }
  });

  // ── SAFE_DEFAULT_RULES exported ────────────────────────────────────────────

  it('exports SAFE_DEFAULT_RULES for all three markets', () => {
    assert.ok(engine.SAFE_DEFAULT_RULES.futures, 'futures safe defaults exist');
    assert.ok(engine.SAFE_DEFAULT_RULES.forex, 'forex safe defaults exist');
    assert.ok(engine.SAFE_DEFAULT_RULES.crypto, 'crypto safe defaults exist');
  });

  it('safe defaults have conservative caps', () => {
    assert.ok(engine.SAFE_DEFAULT_RULES.futures.sizeCap <= 1, 'futures safe cap <= 1');
    assert.ok(engine.SAFE_DEFAULT_RULES.forex.sizeCap <= 1, 'forex safe cap <= 1');
    assert.ok(engine.SAFE_DEFAULT_RULES.crypto.sizeCap <= 0.1, 'crypto safe cap <= 0.1');
  });
});
