'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const { validateRulebook, qualityScore, REQUIRED_PROP_TOP, REQUIRED_RETAIL_TOP } = require('../rulebook-validation.js');

describe('rulebook-validation', () => {

  function propPack(overrides) {
    return Object.assign({
      packId: 'test-eval', category: 'futures', firm: 'Test Firm', product: '50K Eval',
      startBalance: 50000, drawdown: { type: 'end-of-day-trailing', amount: 2000 },
      dailyLoss: { limit: 1000, failsAccount: false },
    }, overrides || {});
  }

  function retailPack(overrides) {
    return Object.assign({
      packId: 'retail-futures', category: 'futures', firm: 'Personal', product: 'Live Futures',
      accountSize: 50000, market: 'futures',
      drawdown: { type: 'end-of-day-trailing', amount: 2000 }, dailyLoss: { limit: 1000 },
    }, overrides || {});
  }

  it('rejects non-object input', () => {
    assert.strictEqual(validateRulebook(null, { type: 'prop' }).valid, false);
  });

  it('rejects arrays', () => {
    assert.strictEqual(validateRulebook([], { type: 'prop' }).valid, false);
  });

  it('accepts a valid prop rulebook', () => {
    const r = validateRulebook(propPack(), { type: 'prop' });
    assert.strictEqual(r.valid, true, 'errors: ' + JSON.stringify(r.errors));
  });

  it('accepts a valid retail rulebook', () => {
    const r = validateRulebook(retailPack(), { type: 'retail' });
    assert.strictEqual(r.valid, true, 'errors: ' + JSON.stringify(r.errors));
  });

  it('detects missing required prop fields', () => {
    const r = validateRulebook({ packId: 'test' }, { type: 'prop' });
    assert.strictEqual(r.valid, false);
    for (const field of REQUIRED_PROP_TOP) {
      if (field !== 'packId') {
        assert.ok(r.errors.some(e => e.includes(field)), 'missing field ' + field);
      }
    }
  });

  it('detects missing required retail fields', () => {
    const r = validateRulebook({ packId: 'test' }, { type: 'retail' });
    assert.strictEqual(r.valid, false);
    for (const field of REQUIRED_RETAIL_TOP) {
      if (field !== 'packId') {
        assert.ok(r.errors.some(e => e.includes(field)), 'missing retail field ' + field);
      }
    }
  });

  it('rejects invalid packId format', () => {
    const r = validateRulebook(propPack({ packId: 'UPPERCASE_BAD' }), { type: 'prop' });
    assert.ok(r.errors.some(e => e.toLowerCase().includes('packid')));
  });

  it('rejects invalid drawdown type', () => {
    const r = validateRulebook(propPack({ drawdown: { type: 'invalid-type', amount: 2000 } }), { type: 'prop' });
    assert.ok(r.errors.some(e => e.includes('drawdown.type')));
  });

  it('rejects drawdown >= startBalance', () => {
    const r = validateRulebook(propPack({ startBalance: 5000, drawdown: { type: 'static', amount: 10000 } }), { type: 'prop' });
    assert.ok(r.errors.some(e => e.includes('drawdown.amount') && e.includes('startBalance')));
  });

  it('warns about missing source URL', () => {
    const r = validateRulebook(propPack(), { type: 'prop' });
    assert.ok(r.warnings.some(w => w.toLowerCase().includes('source')));
  });

  it('qualityScore returns 0 for invalid rulebook', () => {
    const r = validateRulebook({}, { type: 'prop' });
    assert.strictEqual(qualityScore({}, r), 0);
  });

  it('qualityScore is higher for verified rulebooks with sources', () => {
    const base = propPack({ verified: false });
    const enhanced = propPack({ verified: true, source: 'https://example.com', confirmedOn: '2026-01-01' });
    const baseScore = qualityScore(base, validateRulebook(base, { type: 'prop' }));
    const enhancedScore = qualityScore(enhanced, validateRulebook(enhanced, { type: 'prop' }));
    assert.ok(enhancedScore > baseScore, 'enhanced (' + enhancedScore + ') > base (' + baseScore + ')');
  });

  it('accepts all valid drawdown types', () => {
    for (const type of ['end-of-day-trailing', 'intraday-trailing', 'static']) {
      const r = validateRulebook(propPack({ drawdown: { type: type, amount: 2000 } }), { type: 'prop' });
      assert.ok(!r.errors.some(e => e.includes('drawdown.type')), type + ' is accepted');
    }
  });

  it('rejects both amount and amountPct', () => {
    const r = validateRulebook(propPack({ drawdown: { type: 'static', amount: 2000, amountPct: 10 } }), { type: 'prop' });
    assert.ok(r.errors.some(e => e.includes('BOTH amount and amountPct')));
  });

  it('retail does not require startBalance', () => {
    const r = validateRulebook(retailPack(), { type: 'retail' });
    assert.strictEqual(r.valid, true);
    assert.ok(!r.errors.some(e => e.includes('startBalance')));
  });

  it('retail requires market field', () => {
    const raw = Object.assign({}, retailPack());
    delete raw.market;
    const r = validateRulebook(raw, { type: 'retail' });
    assert.ok(r.errors.some(e => e.includes('market')));
  });
});
