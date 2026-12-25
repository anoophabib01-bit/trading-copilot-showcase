'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const catalog = require('../rulebook-catalog.js');

describe('rulebook-catalog', () => {

  it('lists firm packs', () => {
    const all = catalog.listAll();
    assert.ok(Array.isArray(all), 'returns array');
    const firms = all.filter(r => r.source === 'firm');
    assert.ok(firms.length > 0, 'has at least one firm pack: ' + firms.map(f => f.packId).slice(0, 5).join(','));
  });

  it('lists retail rulebooks', () => {
    const all = catalog.listAll();
    const retail = all.filter(r => r.source === 'retail');
    assert.ok(retail.length >= 3, 'has 3 retail rulebooks, got ' + retail.length);
    const markets = retail.map(r => r.market);
    assert.ok(markets.includes('futures'), 'has futures');
    assert.ok(markets.includes('forex'), 'has forex');
    assert.ok(markets.includes('crypto'), 'has crypto');
  });

  it('loads one firm pack by id', () => {
    const apex = catalog.loadOne('apex-50k-eod-eval');
    assert.ok(apex, 'apex pack loads');
    assert.strictEqual(apex.firm, 'Apex Trader Funding');
    assert.strictEqual(apex.source, 'firm');
  });

  it('loads one retail rulebook by id', () => {
    const retail = catalog.loadOne('retail-futures');
    assert.ok(retail, 'retail-futures loads');
    assert.strictEqual(retail.source, 'retail');
    assert.ok('sizeCap' in retail);
  });

  it('returns null for unknown pack id', () => {
    assert.strictEqual(catalog.loadOne('does-not-exist-xyz'), null);
  });

  it('filters by category', () => {
    const futures = catalog.filter({ category: 'futures' });
    assert.ok(futures.length > 0);
    for (const r of futures) assert.strictEqual(r.category, 'futures');
  });

  it('filters by market', () => {
    const forex = catalog.filter({ market: 'forex' });
    assert.ok(forex.length >= 1, 'has forex rulebooks');
  });

  it('filters by account type', () => {
    const prop = catalog.filter({ accountType: 'prop' });
    const live = catalog.filter({ accountType: 'live' });
    assert.ok(prop.length > 0, 'has prop rulebooks');
    assert.ok(live.length >= 3, 'has live rulebooks');
    for (const r of prop) assert.strictEqual(r.accountType, 'prop');
  });

  it('searches by query string', () => {
    const results = catalog.filter({ q: 'apex' });
    assert.ok(results.length > 0, 'apex search returns results');
    assert.ok(results.some(r => String(r.firm || '').toLowerCase().includes('apex')), 'apex firm found');
  });

  it('groups by category', () => {
    const groups = catalog.groupByCategory();
    assert.ok(typeof groups === 'object');
    assert.ok('futures' in groups || 'forex' in groups, 'has at least one category group');
  });

  it('retail rulebooks have valid metadata', () => {
    const all = catalog.listAll();
    for (const r of all.filter(r => r.source === 'retail')) {
      assert.ok(r.packId, r.packId + ' has packId');
      assert.ok(r.market, r.packId + ' has market');
      assert.ok(['futures', 'forex', 'crypto'].includes(r.market), r.packId + ' market is valid');
      assert.strictEqual(r.accountType, 'live', r.packId + ' is live');
      assert.strictEqual(r.valid, true, r.packId + ' is valid');
    }
  });

  it('firm packs have verified status where applicable', () => {
    const all = catalog.listAll();
    const verified = all.filter(r => r.source === 'firm' && r.verified);
    assert.ok(verified.length > 0, 'has verified firm packs');
  });
});
