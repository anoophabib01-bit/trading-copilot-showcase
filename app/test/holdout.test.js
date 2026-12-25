'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitBars, pickBest, holdoutVerdict } = require('../holdout.js');

test('the split is by time: the earlier bars train, the later bars test', () => {
  const bars = [5, 1, 9, 3, 7, 2, 8, 4, 6, 10].map((t) => ({ time: t }));
  const s = splitBars(bars, 0.7);
  assert.deepEqual(s.train.map((b) => b.time), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(s.test.map((b) => b.time), [8, 9, 10]);
});

test('the split does not reorder the caller\'s bars, and survives no bars', () => {
  const bars = [{ time: 2 }, { time: 1 }];
  splitBars(bars);
  assert.deepEqual(bars.map((b) => b.time), [2, 1]);
  assert.deepEqual(splitBars(null), { train: [], test: [] });
});

test('the best setting is the highest expectancy among those with enough trades', () => {
  const rows = [
    { buf: 3, filled: 4, expectancyUsd: 900 },   // best number, too few trades
    { buf: 15, filled: 12, expectancyUsd: 20 },
    { buf: 25, filled: 14, expectancyUsd: 35 },
    { buf: 30, filled: 11, expectancyUsd: null },
  ];
  assert.equal(pickBest(rows, 10).buf, 25);
  assert.equal(pickBest(rows, 50), null);
  assert.equal(pickBest(null, 10), null);
});

test('a setting that pays on unseen bars held; one that loses there did not', () => {
  const best = { buf: 25, filled: 14, expectancyUsd: 35 };
  assert.equal(holdoutVerdict(best, { filled: 10, expectancyUsd: 12 }, 10), 'HELD');
  assert.equal(holdoutVerdict(best, { filled: 10, expectancyUsd: -5 }, 10), 'DID NOT HOLD');
  assert.equal(holdoutVerdict(best, { filled: 10, expectancyUsd: 0 }, 10), 'DID NOT HOLD');
});

test('too few unseen trades is no verdict in either direction', () => {
  const best = { buf: 25, filled: 14, expectancyUsd: 35 };
  assert.equal(holdoutVerdict(best, { filled: 9, expectancyUsd: 500 }, 10), 'TOO FEW TRADES');
  assert.equal(holdoutVerdict(best, null, 10), 'TOO FEW TRADES');
});

test('nothing picked means nothing to test', () => {
  assert.equal(holdoutVerdict(null, { filled: 99, expectancyUsd: 50 }, 10), 'NOTHING TO TEST');
});
