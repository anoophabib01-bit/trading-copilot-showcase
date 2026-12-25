'use strict';
// placed-orders.test.js (2026-09-22)
// The durable half of the origin fix: what the app actually SENT, so the fold
// can later tell an app-placed trade from one Anoop clicked.

const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const store = require('../autonomy-store');
const origin = require('../order-origin');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'placed-')); }

test('a placed order survives a write and a read', () => {
  const d = tmp();
  store.recordPlacedOrder(d, { side: 'buy', qty: 2, symbol: 'MNQZ6', stopPrice: 30750.25, targetPrice: 30870.25, bracketOmitted: true, requestId: 'r1' });
  const back = store.readPlacedOrders(d);
  assert.equal(back.length, 1);
  assert.equal(back[0].side, 'buy');
  assert.equal(back[0].qty, 2);
  assert.equal(back[0].stopPrice, 30750.25, 'the PLAN must survive: it is what makes the trade measurable in R');
  assert.equal(back[0].bracketOmitted, true);
  assert.equal(back[0].kind, 'app-placed-order');
  assert.ok(Number.isFinite(back[0].ts), 'ts is stamped at write time');
});

test('placed orders accumulate, newest last', () => {
  const d = tmp();
  store.recordPlacedOrder(d, { side: 'buy', qty: 2 });
  store.recordPlacedOrder(d, { side: 'sell', qty: 2 });
  const back = store.readPlacedOrders(d);
  assert.equal(back.length, 2);
  assert.equal(back[1].side, 'sell');
});

test('reading from a dir with no placed orders yields an empty list, not a throw', () => {
  assert.deepEqual(store.readPlacedOrders(tmp()), []);
});

test('END TO END: a written order makes its round trip attributable to the app', () => {
  // This is the whole fix in one test. Record what the app sent, then ask the
  // classifier about the broker round trip that resulted.
  const d = tmp();
  const ts = 1790078629000;
  store.recordPlacedOrder(d, { side: 'buy', qty: 2, symbol: 'MNQZ6', stopPrice: 30750.25, ts: ts });
  const trip = { entryAt: ts, at: ts + 16000, side: 'LONG', size: 2, entry: 30790.25, exit: 30791 };
  const placed = store.readPlacedOrders(d);
  assert.equal(origin.classifyOrigin(trip, placed).placedBy, 'app');
  // ...and with no record of the order it stays his, which is the safe direction.
  assert.equal(origin.classifyOrigin(trip, []).placedBy, 'anoop');
});