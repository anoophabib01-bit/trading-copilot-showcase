'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const pc = require('../price-claims');

test('the 3 Nov Debate claim is caught: a bar low called price', () => {
  const t = 'bearish, price pinned at 28102.75, 1.75 pts off PDL 28101.25';
  const r = pc.checkPriceClaims(t, 28143);
  assert.equal(r.ok, false);
  assert.deepEqual(r.wrong.map((w) => w.value), [28102.75]);
});

test('a price claim within 2 points of the quote passes', () => {
  assert.equal(pc.checkPriceClaims('price is trading at 28,142.50 now', 28143).ok, true);
});

test('levels that are not claims about current price are ignored', () => {
  assert.equal(pc.checkPriceClaims('PDL 28101.25 and PDH 28867.25; stop at 28080', 28143).ok, true);
});

test('several claims are all checked', () => {
  const r = pc.checkPriceClaims('price at 28143, later price sits at 28050', 28143);
  assert.deepEqual(r.wrong.map((w) => w.value), [28050]);
});

test('no quote means nothing can be checked', () => {
  assert.equal(pc.checkPriceClaims('price at 28050', null).ok, true);
});

test('the price line names the quote and its time', () => {
  const line = pc.priceNowLine(28143, Date.UTC(2026, 10, 3, 5, 16, 23));
  assert.match(line, /^PRICE NOW \(live quote at 10:46:23 IST\): 28143\./);
  assert.match(line, /only current price/);
});
