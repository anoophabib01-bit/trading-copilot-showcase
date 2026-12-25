'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconstructClosedTradesFromOrders, parseISTTimestamp, istDayStartMs, addedToLoser } = require('../tv-broker-feed.js');

const F = (side, qty, price, time) => ({
  Symbol: 'MNQZ6', Side: side, Type: 'Market', Qty: String(qty),
  'Filled Qty': String(qty), 'Avg Fill Price': String(price),
  Status: 'Filled', 'Update Time': '2026-11-03 ' + time,
});
const DAY = istDayStartMs(parseISTTimestamp('2026-11-03 12:00:00'));
const walk = (orders) => reconstructClosedTradesFromOrders(orders, DAY);

test('every entry fill is kept on the closed trade', () => {
  const t = walk([F('Sell', 1, '28107.75', '10:34:41'), F('Sell', 1, '28114.25', '10:37:12'), F('Buy', 2, '28119.50', '10:37:48')])[0];
  assert.deepEqual(t.entryFills.map((f) => [f.price, f.qty]), [[28107.75, 1], [28114.25, 1]]);
});

test('a short that adds higher is an add to a loser (3 Nov)', () => {
  const t = walk([F('Sell', 1, '28107.75', '10:34:41'), F('Sell', 1, '28114.25', '10:37:12'), F('Buy', 2, '28119.50', '10:37:48')])[0];
  assert.equal(addedToLoser(t), true);
});

test('a long that adds lower is an add to a loser', () => {
  const t = walk([F('Buy', 1, '100', '19:00:00'), F('Buy', 1, '95', '19:01:00'), F('Sell', 2, '96', '19:02:00')])[0];
  assert.equal(addedToLoser(t), true);
});

test('adding even 1 point worse counts (2 Nov scale-in)', () => {
  const t = walk([F('Sell', 1, '28690.25', '20:29:35'), F('Sell', 1, '28691.25', '20:29:48'), F('Buy', 2, '28686.50', '20:30:02')])[0];
  assert.equal(addedToLoser(t), true);
});

test('adding in profit is not an add to a loser', () => {
  const t = walk([F('Sell', 1, '28690.25', '20:29:35'), F('Sell', 1, '28684.00', '20:29:48'), F('Buy', 2, '28680.00', '20:30:02')])[0];
  assert.equal(addedToLoser(t), false);
});

test('one entry fill is never an add', () => {
  const t = walk([F('Buy', 2, '100', '19:00:00'), F('Sell', 2, '101', '19:02:00')])[0];
  assert.equal(addedToLoser(t), false);
});

test('a trade with no fill detail is unknown, not false', () => {
  assert.equal(addedToLoser({ side: 'buy', entryPrice: 1 }), null);
});

test('the joined trade record keeps the entry fills', () => {
  const { joinFoldToWalk } = require('../trade-record-join.js');
  const walkT = walk([F('Sell', 1, '28107.75', '10:34:41'), F('Sell', 1, '28114.25', '10:37:12'), F('Buy', 2, '28119.50', '10:37:48')])[0];
  const fold = [{ size: 2, pnl: -36, at: walkT.exitAt + 1000, evidence: 'fold' }];
  const j = joinFoldToWalk(fold, [walkT]);
  assert.equal(j.merged[0].entryFills.length, 2);
  assert.equal(addedToLoser(j.merged[0]), true);
});
