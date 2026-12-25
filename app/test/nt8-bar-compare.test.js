'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fromArchive, compareBars, bestOffset } = require('../nt8-bar-compare.js');

const app = (time, close = 100, over = {}) => ({ time, open: 99, high: 101, low: 98, close, volume: 10, ...over });

test('archive rows become app bars in seconds', () => {
  assert.deepEqual(fromArchive([{ t: 1790003100000, o: 1, h: 2, l: 0, c: 1.5, v: 7 }]), [{ time: 1790003100, open: 1, high: 2, low: 0, close: 1.5, volume: 7 }]);
});

test('archive rows already in seconds stay in seconds', () => {
  assert.equal(fromArchive([{ t: 1790003100, o: 1, h: 2, l: 0, c: 1, v: 7 }])[0].time, 1790003100);
});

test('identical bars match fully', () => {
  const r = compareBars([app(300), app(600)], [app(300), app(600)]);
  assert.equal(r.compared, 2);
  assert.equal(r.priceMatches, 2);
  assert.deepEqual(r.priceDiffs, []);
});

test('a bar on only one side is counted, not compared', () => {
  const r = compareBars([app(300), app(600)], [app(600), app(900)]);
  assert.equal(r.compared, 1);
  assert.equal(r.onlyTv, 1);
  assert.equal(r.onlyNt8, 1);
});

test('a price difference reports the bar and the fields', () => {
  const r = compareBars([app(300)], [app(300, 100.25)]);
  assert.equal(r.priceMatches, 0);
  assert.deepEqual(r.priceDiffs[0], { time: 300, fields: { close: [100, 100.25] } });
});

test('volume does not count as a price difference, but is measured', () => {
  const r = compareBars([app(300, 100, { volume: 100 })], [app(300, 100, { volume: 110 })]);
  assert.equal(r.priceMatches, 1);
  assert.equal(r.medianVolumeDiffPct, 10);
});

test('nothing in common compares nothing', () => {
  const r = compareBars([app(300)], [app(900)]);
  assert.equal(r.compared, 0);
  assert.equal(r.matchPct, null);
});

test('bestOffset finds bars aligned at zero', () => {
  const closes = [100, 103, 101, 107, 104];
  const tv = closes.map((c, i) => app(i * 300, c));
  assert.equal(bestOffset(tv, tv, 300).offset, 0);
});

test('bestOffset finds a one-bar shift', () => {
  const closes = [100, 103, 101, 107, 104, 110];
  const tv = closes.map((c, i) => app(i * 300, c));
  const shifted = closes.map((c, i) => app((i + 1) * 300, c));
  assert.equal(bestOffset(tv, shifted, 300).offset, 300);
});

test('an archive wrapped in an object with long field names is read too', () => {
  const bars = fromArchive({ symbol: 'CME_MINI:MNQ1!', bars: [{ time: 1782072000, open: 1, high: 2, low: 0, close: 1.5, volume: 7 }] });
  assert.deepEqual(bars, [{ time: 1782072000, open: 1, high: 2, low: 0, close: 1.5, volume: 7 }]);
});
