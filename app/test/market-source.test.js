'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMarketSource, CAPABILITIES } = require('../market-source.js');

const fakes = (tag) => Object.fromEntries(CAPABILITIES.map((c) => [c, async (...args) => ({ tag, c, args })]));

test('every capability defaults to TradingView', async () => {
  const s = createMarketSource({ tv: fakes('tv'), nt8: fakes('nt8') });
  for (const c of CAPABILITIES) {
    assert.equal(s.sourceOf(c), 'tv');
    assert.equal((await s[c]()).tag, 'tv');
  }
});

test('a capability moves only when chosen and nt8 exists', async () => {
  const s = createMarketSource({ tv: fakes('tv'), nt8: fakes('nt8'), choice: { getBars: 'nt8' } });
  assert.equal((await s.getBars('5', 3)).tag, 'nt8');
  assert.equal((await s.getQuote()).tag, 'tv');
});

test('choosing nt8 with no nt8 source stays on TradingView', async () => {
  const s = createMarketSource({ tv: fakes('tv'), choice: { getBars: 'nt8' } });
  assert.equal(s.sourceOf('getBars'), 'tv');
  assert.equal((await s.getBars('5', 3)).tag, 'tv');
});

test('arguments and results pass through untouched', async () => {
  const s = createMarketSource({ tv: fakes('tv') });
  assert.deepEqual((await s.getBars('15', 40)).args, ['15', 40]);
});

test('a rejection from the source reaches the caller unchanged', async () => {
  const boom = new Error('boom');
  const s = createMarketSource({ tv: { ...fakes('tv'), getBars: async () => { throw boom; } } });
  await assert.rejects(s.getBars('5', 3), (e) => e === boom);
});

test('a missing TradingView capability fails at start, not in a session', () => {
  assert.throws(() => createMarketSource({ tv: {} }), /getBars/);
});

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function bodyOf(signature) {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, signature);
  const next = src.slice(start + signature.length).search(/\n(async )?function /);
  return src.slice(start, start + signature.length + next);
}

test('the shared reads delegate to the source layer', () => {
  assert.ok(bodyOf('async function getFullBars(').includes('marketSource.getBars('));
  assert.ok(bodyOf('async function getBarsAndLabels(').includes('marketSource.getBarsAndLabels('));
  assert.ok(bodyOf('async function getCurrentPriceMechanical(').includes('marketSource.getQuote('));
  assert.ok(bodyOf('async function getKeyLevelsSnapshot(').includes('marketSource.getKeyLevels('));
  assert.ok(bodyOf('async function getCurrentChartSymbol(').includes('marketSource.getSymbol('));
});

test('the TradingView code moved unchanged into its tv version', () => {
  const body = bodyOf('async function tvGetFullBars(');
  assert.ok(body.includes('withChartLock'));
  assert.ok(body.includes('archiveBars'));
  assert.ok(bodyOf('async function tvGetKeyLevels(').includes('data_get_pine_lines'));
});

test('choice is empty, so nothing can reach NT8 in this phase', () => {
  assert.ok(src.includes('choice: {}'));
  assert.ok(!/createMarketSource\(\{[^}]*nt8:/.test(src));
});
