'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../watch-timeframes');

test('keys and labels keep the names the watchers always had', () => {
  assert.equal(W.keyOf(60), '1h');
  assert.equal(W.keyOf(30), '30m');
  assert.equal(W.keyOf(240), '4h');
  assert.equal(W.labelOf(45), '45M');
  assert.equal(W.minOf('1h'), 60);
  assert.equal(W.minOf('10m'), 10);
  assert.equal(W.minOf('7m'), null, 'off the menu');
});

test('a list is cleaned to menu values, no repeats, longest first, at most four', () => {
  assert.deepEqual(W.normaliseList([5, '15', 7, 5, 240, 1, 3, 60], 'engulf'), [240, 60, 15, 5]);
  assert.deepEqual(W.normaliseList(['1h', '30m'], 'fvg'), [60, 30]);
});

test('an empty or broken list falls back to the defaults the desk always watched', () => {
  assert.deepEqual(W.normaliseList([], 'engulf'), [60, 30, 15, 5]);
  assert.deepEqual(W.normaliseList(null, 'fvg'), [30]);
  assert.deepEqual(W.normalise(undefined), { engulf: [60, 30, 15, 5], fvg: [30], off: [] });
});

test('switched-off watchers are kept only while their timeframe is chosen', () => {
  const n = W.normalise({ engulf: [60, 5], fvg: [30], off: ['engulf-5m', 'engulf-15m', 'fvg-30m', 'fvg-30m'] });
  assert.deepEqual(n.off, ['engulf-5m', 'fvg-30m']);
});

test('the watcher table carries the timeframe code, label and a bounded fallback poll', () => {
  assert.deepEqual(W.tableFor([5, 240]), {
    '5m': { tfCode: '5', label: '5M', intervalMs: 15000 },
    '4h': { tfCode: '240', label: '4H', intervalMs: 60000 },
  });
});

test('one switch per pattern: a whole kind can be switched off and is kept', () => {
  assert.deepEqual(W.normalise({ off: ['engulf', 'fvg-30m', 'bogus'] }).off, ['engulf', 'fvg-30m']);
});
