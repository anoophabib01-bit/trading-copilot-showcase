'use strict';
// Cases taken from a real Tradovate export. See csv-import.js and
// TradeIdentity.supersedeLumpedRows for why each one matters.
const test = require('node:test'), assert = require('node:assert');
const { parseCsvTrades } = require('../csv-import');
const TradeIdentity = require('../core/trade-identity');

const H = 'symbol,qty,buyFillId,sellFillId,pnl,boughtTimestamp,soldTimestamp\n';
const row = (s, q, b, x, p, a, c) => [s, q, b, x, p, a, c].join(',') + '\n';
const all = r => Object.values(r.byDate).reduce((a, d) => a.concat(d), []);

const FLIPS = H +
  row('MGCZ6', 1, 1, 7, '$(69.00)', '10/14/2026 05:00:00', '10/14/2026 05:30:00') +
  row('MGCZ6', 1, 2, 7, '$(76.00)', '10/14/2026 05:37:26', '10/14/2026 05:30:00') +
  row('MGCZ6', 1, 2, 8, '$(101.00)', '10/14/2026 05:37:26', '10/14/2026 06:40:00') +
  row('MGCZ6', 1, 3, 8, '$(96.00)', '10/14/2026 06:55:34', '10/14/2026 06:40:00') +
  row('MGCZ6', 1, 3, 9, '$(438.00)', '10/14/2026 06:55:34', '10/14/2026 18:03:42');

test('a fill shared by a reversal does not merge the trades', () => {
  const t = all(parseCsvTrades(FLIPS, {}, 2));
  assert.strictEqual(t.length, 5);
  assert.ok(t.every(x => x.size === 1));
  assert.strictEqual(t.reduce((a, x) => a + x.pnl, 0), -780);
});

test('a partial fill in one direction still merges', () => {
  const csv = H + row('MNQZ6', 1, 1, 7, '$10.00', '10/14/2026 09:00:00', '10/14/2026 09:05:00') + row('MNQZ6', 1, 1, 8, '$12.00', '10/14/2026 09:00:00', '10/14/2026 09:06:00');
  const t = all(parseCsvTrades(csv, {}, 2));
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].size, 2);
});

test('rows closing together are one position across fill ids', () => {
  const csv = H + row('MGCZ6', 4, 1, 7, '$220.00', '10/21/2026 15:31:42', '10/21/2026 16:05:00') + row('MGCZ6', 1, 2, 8, '$55.00', '10/21/2026 15:31:44', '10/21/2026 16:05:00') + row('MGCZ6', 2, 3, 9, '$110.00', '10/21/2026 15:31:45', '10/21/2026 16:05:00');
  const t = all(parseCsvTrades(csv, {}, 2));
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].size, 7);
  assert.strictEqual(t[0].pnl, 385);
});

test('the same close time in another instrument stays separate', () => {
  const csv = H + row('MGCZ6', 1, 1, 7, '$10.00', '10/21/2026 15:31:42', '10/21/2026 16:05:00') + row('MNQZ6', 1, 2, 8, '$20.00', '10/21/2026 15:31:42', '10/21/2026 16:05:00');
  assert.strictEqual(all(parseCsvTrades(csv, {}, 2)).length, 2);
});

const inc = list => list.map(([t, x, pnl, size]) => ({ t, x, pnl, size }));
const csvRow = (t, x, pnl, size) => ({ t, x, pnl, size, source: 'csv' });

test('re-import replaces a lumped row instead of double counting', () => {
  const store = { '2026-10-13': [csvRow(100000, 900000, -780, 5)] };
  const incoming = inc([[100000, 200000, -69, 1], [200000, 300000, -76, 1], [300000, 400000, -101, 1], [400000, 500000, -96, 1], [500000, 900000, -438, 1]]);
  const r = TradeIdentity.supersedeLumpedRows(store, incoming);
  assert.strictEqual(r.store['2026-10-13'].length, 0);
  assert.deepStrictEqual(r.touched, ['2026-10-13']);
});

test('re-import replaces split rows with the one real position', () => {
  const store = { d: [csvRow(1000, 9000, 220, 4), csvRow(3000, 9000, 55, 1), csvRow(4000, 9000, 110, 2)] };
  const r = TradeIdentity.supersedeLumpedRows(store, inc([[1000, 9000, 385, 7]]));
  assert.strictEqual(r.store.d.length, 0);
});

test('live rows are never removed', () => {
  const store = { d: [{ t: 100000, x: 900000, pnl: -780, size: 5, source: 'live' }] };
  const r = TradeIdentity.supersedeLumpedRows(store, inc([[100000, 300000, -300, 1], [300000, 900000, -480, 1]]));
  assert.strictEqual(r.store.d.length, 1);
  assert.strictEqual(r.dropped, 0);
});

test('a row stays when the dollars do not prove the match', () => {
  const store = { d: [csvRow(100000, 900000, -780, 5)] };
  const r = TradeIdentity.supersedeLumpedRows(store, inc([[100000, 300000, -300, 1], [300000, 900000, -400, 1]]));
  assert.strictEqual(r.store.d.length, 1);
});

test('re-importing the same new-shape file changes nothing', () => {
  const rows = [csvRow(100000, 200000, -69, 1), csvRow(200000, 300000, -76, 1)];
  const r = TradeIdentity.supersedeLumpedRows({ d: rows }, inc([[100000, 200000, -69, 1], [200000, 300000, -76, 1]]));
  assert.strictEqual(r.dropped, 0);
});

test('the input store is not mutated', () => {
  const store = { d: [csvRow(100000, 900000, -100, 2)] };
  TradeIdentity.supersedeLumpedRows(store, inc([[100000, 300000, -40, 1], [300000, 900000, -60, 1]]));
  assert.strictEqual(store.d.length, 1);
});
