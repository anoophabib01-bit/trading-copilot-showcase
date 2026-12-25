// node --test test/deal-trades.test.js
// Forex desk F2 Task 5: a forex trade is one MT5 position. Its money is the sum of its deals' own profit +
// commission + swap + fee (the broker's figures, never recomputed). This is why the FTMO day reads 17 trades,
// $6.59, where the futures balance-at-flat fold counted 1 (hedged positions overlap; the account was rarely flat).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const D = require('../deal-trades');

const deal = (o) => Object.assign({ instrument: 'EURUSD', side: 'Long', entry: 'In', quantity: 0.02, price: 1.1, profit: 0, commission: -0.05, swap: 0, fee: 0, time_utc: '2026-11-16T08:00:00.000Z' }, o);

test('one position, in and out: one closed trade with the deals\' own money', () => {
  const r = D.dealTrades([
    deal({ execution_id: 'e1', position_id: 'p1', entry: 'In', side: 'Long', quantity: 0.1, price: 1.10173, commission: -0.25, time_utc: '2026-11-16T07:34:50.796Z' }),
    deal({ execution_id: 'e2', position_id: 'p1', entry: 'Out', side: 'Short', quantity: 0.1, price: 1.10198, profit: 2.5, commission: -0.25, time_utc: '2026-11-16T07:40:00.000Z' }),
  ]);
  assert.equal(r.closed.length, 1);
  assert.equal(r.open.length, 0);
  const t = r.closed[0];
  assert.deepEqual({ positionId: t.positionId, symbol: t.symbol, side: t.side, lots: t.lots, pnl: t.pnl, commission: t.commission, exits: t.exits },
    { positionId: 'p1', symbol: 'EURUSD', side: 'LONG', lots: 0.1, pnl: 2.0, commission: -0.5, exits: 1 });
  assert.equal(t.entryPrice, 1.10173);
  assert.equal(t.exitPrice, 1.10198);
  assert.equal(t.entryAt, Date.parse('2026-11-16T07:34:50.796Z'));
  assert.equal(t.exitAt, Date.parse('2026-11-16T07:40:00.000Z'));
});

test('a partial close stays one trade; money is both exits (Review Focus 2)', () => {
  const r = D.dealTrades([
    deal({ execution_id: 'a', position_id: 'p2', entry: 'In', side: 'Long', quantity: 0.04, price: 1.1018, commission: -0.1 }),
    deal({ execution_id: 'b', position_id: 'p2', entry: 'Out', side: 'Short', quantity: 0.02, price: 1.1017, profit: -0.2, commission: -0.05, time_utc: '2026-11-16T08:01:00.000Z' }),
    deal({ execution_id: 'c', position_id: 'p2', entry: 'Out', side: 'Short', quantity: 0.02, price: 1.1019, profit: 0.2, commission: -0.05, time_utc: '2026-11-16T08:02:00.000Z' }),
  ]);
  assert.equal(r.closed.length, 1);
  assert.equal(r.closed[0].exits, 2);
  assert.equal(r.closed[0].pnl, -0.2);
  assert.equal(r.closed[0].exitPrice, 1.1018, 'volume-weighted exit price');
  assert.equal(r.closed[0].exitAt, Date.parse('2026-11-16T08:02:00.000Z'), 'closed at the last exit');
});

test('a re-sent day (MT5 restarted) changes nothing: deals are deduped by execution_id (Review Focus 3)', () => {
  const day = [
    deal({ execution_id: 'x1', position_id: 'p3', entry: 'In', quantity: 0.05 }),
    deal({ execution_id: 'x2', position_id: 'p3', entry: 'Out', side: 'Short', quantity: 0.05, profit: 1, commission: -0.1 }),
  ];
  assert.deepEqual(D.dealTrades(day.concat(day)), D.dealTrades(day));
});

test('swap and fee count, to the cent', () => {
  const r = D.dealTrades([
    deal({ execution_id: 's1', position_id: 'p4', entry: 'In', commission: -0.05 }),
    deal({ execution_id: 's2', position_id: 'p4', entry: 'Out', side: 'Short', profit: 1.1, commission: -0.05, swap: -0.12, fee: -0.01 }),
  ]);
  assert.equal(r.closed[0].pnl, 0.87);
  assert.equal(r.closed[0].swap, -0.12);
  assert.equal(r.closed[0].fee, -0.01);
});

test('an open position is not a closed trade; its entry costs are kept for the balance cross-check (Review Focus 4)', () => {
  const r = D.dealTrades([deal({ execution_id: 'o1', position_id: 'p5', entry: 'In', quantity: 0.02, commission: -0.05 })]);
  assert.equal(r.closed.length, 0);
  assert.equal(r.open.length, 1);
  assert.equal(r.open[0].lots, 0.02);
  assert.equal(r.open[0].exitAt, null);
  assert.equal(D.balanceChange(r), -0.05);
});

test('a symbol with no dollar pip value still makes a trade: money comes from the deals (Review Focus 5)', () => {
  const r = D.dealTrades([
    deal({ execution_id: 'j1', position_id: 'p6', instrument: 'USDJPY', entry: 'In' }),
    deal({ execution_id: 'j2', position_id: 'p6', instrument: 'USDJPY', entry: 'Out', side: 'Short', profit: -3.4, commission: -0.05 }),
  ]);
  assert.equal(r.closed[0].symbol, 'USDJPY');
  assert.equal(r.closed[0].pnl, -3.5);
});

test('a feed record has the shape the day record and receipts read', () => {
  const [t] = D.dealTrades([
    deal({ execution_id: 'f1', position_id: 'p7', instrument: 'EURUSD#584880898', entry: 'In', side: 'Short', quantity: 0.05, price: 1.102 }),
    deal({ execution_id: 'f2', position_id: 'p7', instrument: 'EURUSD#584880898', entry: 'Out', side: 'Long', quantity: 0.05, price: 1.1, profit: 10, commission: -0.1, time_utc: '2026-11-16T09:00:00.000Z' }),
  ]).closed;
  assert.deepEqual(D.toFeedRecord(t), {
    size: 0.05, pnl: 9.85, at: Date.parse('2026-11-16T09:00:00.000Z'), entryAt: Date.parse('2026-11-16T08:00:00.000Z'), exitAt: Date.parse('2026-11-16T09:00:00.000Z'),
    entryPrice: 1.102, exitPrice: 1.1, symbol: 'EURUSD', side: 'sell', inferred: false, pnlUnknown: false,
    source: 'mt5-deals', positionId: 'p7',
  });
});

// The real FTMO day (private fixture, never committed). Skipped with a message where the file is absent.
const FIXTURE = path.join(__dirname, '..', '..', 'cloud', 'desk', 'test', 'fixtures', 'private', 'ftmo-day.mjs');
test('the real FTMO day: 17 closed trades, $6.59, one 0.02-lot trade open, balance change $6.54', { skip: !fs.existsSync(FIXTURE) && 'private fixture absent' }, async () => {
  const { session } = await import(pathToFileURL(FIXTURE).href);
  const execs = session.filter((r) => r[1] === 'execution').map((r) => Object.assign({ time_utc: r[2].time }, r[2]));
  const r = D.dealTrades(execs);
  assert.equal(r.closed.length, 17);
  assert.equal(Math.round(r.closed.reduce((s, t) => s + t.pnl, 0) * 100) / 100, 6.59);
  assert.equal(r.open.length, 1);
  assert.equal(r.open[0].positionId, '584893555');
  assert.equal(r.open[0].lots, 0.02);
  const partial = r.closed.find((t) => t.positionId === '584890305');
  assert.equal(partial.exits, 2);
  assert.equal(partial.pnl, -0.26);
  assert.equal(D.balanceChange(r), 6.54);
});
