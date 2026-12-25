const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tier = require('../tier.js');

/* ------------------------------------------------------------------ *
 * The safety property. If this file only had one test, it would be
 * the first one below: an install with no licence must keep its teeth.
 * ------------------------------------------------------------------ */

test('NO LICENCE MEANS FULL ENFORCEMENT — an existing install cannot be loosened by this module', () => {
  const lic = tier.readLicence(path.join(os.tmpdir(), 'definitely-not-here-' + Date.now() + '.json'));
  assert.strictEqual(lic.present, false);
  assert.strictEqual(lic.tier, 'local');
  assert.strictEqual(tier.isEnforcing(lic.tier), true);
});

test('the default tier is the ENFORCING one, not free', () => {
  assert.strictEqual(tier.DEFAULT_TIER, 'local');
  assert.notStrictEqual(tier.DEFAULT_TIER, tier.FREE);
});

test('garbage input falls back to the enforcing default, never to free', () => {
  const junk = [undefined, null, '', 'ultra', 'FREE-TRIAL', 42, {}, { tier: 'nope' }, []];
  junk.forEach(function (j) {
    assert.strictEqual(tier.resolveTier(j), 'local', 'resolveTier(' + JSON.stringify(j) + ') must not open the gate');
  });
});

test('valid tiers resolve, and are case/whitespace tolerant', () => {
  assert.strictEqual(tier.resolveTier('free'), 'free');
  assert.strictEqual(tier.resolveTier('  FREE '), 'free');
  assert.strictEqual(tier.resolveTier('Local'), 'local');
  assert.strictEqual(tier.resolveTier('cloud'), 'cloud');
  assert.strictEqual(tier.resolveTier({ tier: 'free' }), 'free');
});

test('isEnforcing is true for every tier except free', () => {
  assert.strictEqual(tier.isEnforcing('free'), false);
  assert.strictEqual(tier.isEnforcing('local'), true);
  assert.strictEqual(tier.isEnforcing('cloud'), true);
});

/* ------------------------------------------------------------ *
 * Paid tiers must pass the verdict through BYTE FOR BYTE.
 * ------------------------------------------------------------ */

test('readLicence reads a real file, and a corrupt one is treated as no licence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-tier-'));
  try {
    const good = path.join(dir, 'good.json');
    fs.writeFileSync(good, JSON.stringify({ tier: 'free', key: 'ABC-123' }));
    const lic = tier.readLicence(good);
    assert.strictEqual(lic.present, true);
    assert.strictEqual(lic.tier, 'free');
    assert.strictEqual(lic.raw.key, 'ABC-123');

    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, '{ this is not json');
    const broken = tier.readLicence(bad);
    assert.strictEqual(broken.present, false);
    assert.strictEqual(broken.tier, 'local', 'a corrupt licence must not open the gate');

    const unknown = path.join(dir, 'unknown.json');
    fs.writeFileSync(unknown, JSON.stringify({ tier: 'enterprise-plus' }));
    assert.strictEqual(tier.readLicence(unknown).tier, 'local', 'an unrecognised tier must not open the gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
