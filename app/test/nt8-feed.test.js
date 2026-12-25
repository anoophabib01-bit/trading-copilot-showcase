'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshState, applySnapshot, applyEvent } = require('../nt8-feed.js');

const snapshot = (over = {}) => ({
  boot_id: 'b1',
  seq: 10,
  accounts: [{
    name: 'LUCID',
    connection: 'Connected',
    cash_value: 25000,
    net_liquidation: 25100,
    realized_pnl: 50,
    unrealized_pnl: 50,
    positions: [],
    orders: [],
    executions: [],
    ...over,
  }, { name: 'OTHER', connection: 'Connected', cash_value: 1, net_liquidation: 1, realized_pnl: 1, unrealized_pnl: 1, positions: [], orders: [], executions: [] }],
});
const ready = (over) => applySnapshot(freshState('LUCID'), snapshot(over));
const event = (seq, type, data, account = 'LUCID', boot_id = 'b1') => ({ seq, boot_id, ts_utc: 't', type, account, data });
const fill = (execution_id, quantity = 1, price = 100) => ({ execution_id, order_id: 'o1', instrument: 'MNQ 12-26', side: 'Long', quantity, price, commission: 0.5, time_et: 't' });

test('a fresh state is not trusted', () => {
  assert.equal(freshState('LUCID').trusted, false);
});

test('a snapshot sets trusted true and seq from the snapshot', () => {
  const s = ready();
  assert.equal(s.trusted, true);
  assert.equal(s.seq, 10);
  assert.equal(s.bootId, 'b1');
  assert.equal(s.balance, 25000);
  assert.equal(s.netLiq, 25100);
  assert.equal(s.realizedPnl, 50);
});

test('a snapshot without the pinned account is not trusted', () => {
  const s = applySnapshot(freshState('MISSING'), snapshot());
  assert.equal(s.trusted, false);
});

test('a snapshot whose account is not Connected is not trusted', () => {
  assert.equal(ready({ connection: 'Disconnected' }).trusted, false);
});

test('events at or below seq are ignored', () => {
  const s = ready();
  const r = applyEvent(s, event(10, 'account', { item: 'CashValue', value: 1 }));
  assert.equal(r.needResync, false);
  assert.equal(r.state.balance, 25000);
});

test('a seq gap asks for a resync and drops trust', () => {
  const r = applyEvent(ready(), event(12, 'account', { item: 'CashValue', value: 1 }));
  assert.equal(r.needResync, true);
  assert.equal(r.state.trusted, false);
  assert.equal(r.state.balance, 25000);
});

test('a new boot_id asks for a resync', () => {
  const r = applyEvent(ready(), event(11, 'account', { item: 'CashValue', value: 1 }, 'LUCID', 'b2'));
  assert.equal(r.needResync, true);
  assert.equal(r.state.trusted, false);
});

test('account events update their value', () => {
  let s = ready();
  s = applyEvent(s, event(11, 'account', { item: 'CashValue', value: 25010 })).state;
  s = applyEvent(s, event(12, 'account', { item: 'NetLiquidation', value: 25020 })).state;
  s = applyEvent(s, event(13, 'account', { item: 'RealizedProfitLoss', value: 60 })).state;
  s = applyEvent(s, event(14, 'account', { item: 'UnrealizedProfitLoss', value: -5 })).state;
  assert.deepEqual([s.balance, s.netLiq, s.realizedPnl, s.unrealizedPnl], [25010, 25020, 60, -5]);
  assert.equal(s.seq, 14);
});

test('a position event sets the position and qty 0 removes it', () => {
  let s = ready();
  s = applyEvent(s, event(11, 'position', { instrument: 'MNQ 12-26', quantity: -2, avg_price: 100 })).state;
  assert.deepEqual(s.positions, [{ instrument: 'MNQ 12-26', qty: -2, avgPrice: 100 }]);
  s = applyEvent(s, event(12, 'position', { instrument: 'MNQ 12-26', quantity: 0, avg_price: 0 })).state;
  assert.deepEqual(s.positions, []);
});

test('the same execution_id twice is one fill and the later version wins', () => {
  let s = ready();
  s = applyEvent(s, event(11, 'execution', fill('e1', 1, 100))).state;
  s = applyEvent(s, event(12, 'execution', fill('e1', 1, 101))).state;
  assert.equal(s.executions.length, 1);
  assert.equal(s.executions[0].price, 101);
});

test('a reconnect mid-position keeps the position without inventing a fill', () => {
  const open = { positions: [{ instrument: 'MNQ 12-26', quantity: 2, avg_price: 100 }], executions: [fill('e1', 2)] };
  let s = ready(open);
  s = applyEvent(s, event(11, 'connection', { status: 'Disconnected' })).state;
  assert.equal(s.trusted, false);
  assert.equal(s.positions[0].qty, 2);
  s = applySnapshot(s, { ...snapshot(open), boot_id: 'b2', seq: 3 });
  assert.equal(s.trusted, true);
  assert.equal(s.seq, 3);
  assert.deepEqual(s.positions, [{ instrument: 'MNQ 12-26', qty: 2, avgPrice: 100 }]);
  assert.equal(s.executions.length, 1);
});

test('another account advances seq but changes nothing', () => {
  const s = ready();
  const r = applyEvent(s, event(11, 'position', { instrument: 'MNQ 12-26', quantity: 5, avg_price: 1 }, 'OTHER'));
  assert.equal(r.state.seq, 11);
  assert.deepEqual(r.state.positions, []);
  assert.equal(r.needResync, false);
});

test('a Connected event alone does not restore trust', () => {
  let s = ready();
  s = applyEvent(s, event(11, 'connection', { status: 'Disconnected' })).state;
  s = applyEvent(s, event(12, 'connection', { status: 'Connected' }));
  assert.equal(s.state.trusted, false);
  assert.equal(s.needResync, true);
});

test('applying an event never mutates its input', () => {
  const s = ready();
  const before = JSON.stringify(s);
  applyEvent(s, event(11, 'execution', fill('e1')));
  assert.equal(JSON.stringify(s), before);
});
