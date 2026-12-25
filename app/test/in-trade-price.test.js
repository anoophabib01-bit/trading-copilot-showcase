'use strict';
// ── in-trade-price.test.js (2026-09-23) ────────────────────────────────────
// IN TRADE reported "no price yet" for the life of every trade: it looked the
// bar cache up under the BROKER's contract (MNQZ6) while the cache is keyed by
// the CHART's symbol (CME_MINI:MNQ1!). No price means no R, so it could never
// reach WEAKENING, BROKEN or the time stop.
//
// The fix routes the lookup through position-protection.sameInstrument, which
// is the one place in this repo that knows MNQZ6 and CME_MINI:MNQ1! are the
// same instrument. These tests pin the routing, not a second implementation.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const pp = require('../position-protection');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function body() {
  const start = src.indexOf('function inTradePrice(');
  assert.ok(start > 0, 'inTradePrice is gone');
  const end = src.indexOf('function inTradeContext(', start);
  assert.ok(end > start, 'could not find the end of inTradePrice');
  return src.slice(start, end);
}

test('the resolver agrees the broker contract and the chart symbol are one instrument', () => {
  assert.strictEqual(pp.sameInstrument('MNQZ6', 'CME_MINI:MNQ1!'), true);
  assert.strictEqual(pp.sameInstrument('MNQZ6', 'MNQ1!'), true);
});

test('and refuses to confuse two different instruments', () => {
  assert.strictEqual(pp.sameInstrument('MNQZ6', 'CME_MINI:MGC1!'), false);
  assert.strictEqual(pp.sameInstrument('MGCZ6', 'CME_MINI:MNQ1!'), false);
});

test('inTradePrice routes the lookup through that resolver', () => {
  const b = body();
  assert.ok(b.includes('positionProtection.sameInstrument('),
    'it must not key the cache on the raw broker symbol');
  assert.ok(b.includes('_chartSym'), 'it must fall back to the chart symbol');
});

test('it no longer keys the cache on the raw broker symbol alone', () => {
  const b = body();
  assert.ok(!b.includes("barCache.get(symbol || chartSymbolCache.symbol"),
    'that is the exact line that missed on every call');
});

test('a different instrument is NOT silently priced from the chart', () => {
  const b = body();
  // The family check must gate the substitution, or an MGC position on an MNQ
  // chart would be given an MNQ price.
  assert.ok(b.includes('sameInstrument(symbol, _chartSym))'), 'the substitution must be family-gated');
});

test('an absent cache still returns null, never zero', () => {
  const b = body();
  assert.ok(b.includes('return null;'), 'a missing price must stay missing');
});
