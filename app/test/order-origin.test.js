'use strict';
// order-origin.test.js (2026-09-22)
// A pure lookup that must fail toward anoop: mislabelling one of HIS trades as
// the machine corrupts the very comparison this stream exists for.

const test = require('node:test');
const assert = require('node:assert');
const O = require('../order-origin');

// The real record from the 2026-09-22 test trade.
const TRADE = { entryAt: 1790078629000, at: 1790078645260, side: 'LONG', size: 2, entry: 30790.25, exit: 30791, pnl: -0.8 };
const PLACED = [{ ts: 1790078629000, side: 'buy', qty: 2 }, { ts: 1790078646000, side: 'sell', qty: 2 }];

test('THE BUG: a round trip the app opened is attributed to the app', () => {
  const r = O.classifyOrigin(TRADE, PLACED);
  assert.equal(r.placedBy, 'app');
  assert.equal(r.matched.side, 'buy');
  assert.equal(r.deltaMs, 0);
});

test('with no app orders on record the trade stays a human trade', () => {
  assert.equal(O.classifyOrigin(TRADE, []).placedBy, 'anoop');
  assert.equal(O.classifyOrigin(TRADE, []).matched, null);
});

test('a LONG is matched by a BUY and a SHORT by a SELL, never the other way', () => {
  assert.equal(O.entrySideFor({ side: 'LONG' }), 'buy');
  assert.equal(O.entrySideFor({ side: 'SHORT' }), 'sell');
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'SHORT', size: 2 }, [{ ts: 1000, side: 'buy', qty: 2 }]).placedBy, 'anoop');
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'SHORT', size: 2 }, [{ ts: 1000, side: 'sell', qty: 2 }]).placedBy, 'app');
});

test('an order outside the tolerance window does not match', () => {
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'LONG', size: 2 }, [{ ts: 11000, side: 'buy', qty: 2 }]).placedBy, 'anoop');
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'LONG', size: 2 }, [{ ts: 4000, side: 'buy', qty: 2 }]).placedBy, 'app');
});

test('a quantity mismatch refuses the match rather than guessing', () => {
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'LONG', size: 2 }, [{ ts: 1000, side: 'buy', qty: 4 }]).placedBy, 'anoop');
});

test('an unknown quantity on either side still allows a time and side match', () => {
  assert.equal(O.classifyOrigin({ entryAt: 1000, side: 'LONG' }, [{ ts: 1000, side: 'buy' }]).placedBy, 'app');
});

test('the CLOSING order alone does not attribute the trade to the app', () => {
  // Only the exit is present: the app closed a position it did not open, which
  // is exactly what happens when he opens by hand and the app flattens it.
  assert.equal(O.classifyOrigin(TRADE, [{ ts: 1790078646000, side: 'sell', qty: 2 }]).placedBy, 'anoop');
});

test('the nearest match wins when several are in range', () => {
  const r = O.classifyOrigin({ entryAt: 10000, side: 'LONG', size: 2 }, [
    { ts: 13000, side: 'buy', qty: 2, tag: 'far' },
    { ts: 10100, side: 'buy', qty: 2, tag: 'near' },
  ]);
  assert.equal(r.matched.tag, 'near');
});

test('an unreadable trade is filed as a human trade, never as the app', () => {
  for (const bad of [null, undefined, {}, { side: 'LONG' }, { entryAt: 1000 }]) {
    assert.equal(O.classifyOrigin(bad, PLACED).placedBy, 'anoop', JSON.stringify(bad));
  }
  assert.equal(O.matchPlacedOrder(null, PLACED), null);
});