'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProtectionWatch, assess } = require('../protection-watch');

const pos = (side, qty) => [{ Symbol: 'CME_MINI:MNQ1!', Side: side, Qty: String(qty), 'Avg Fill Price': '28100' }];
const ord = (side, type, extra) => Object.assign({ Symbol: 'CME_MINI:MNQ1!', Side: side, Type: type, Qty: '1', Status: 'Working', 'Order ID': side + type }, extra || {});

test('a sell stop protects a long', () => {
  const a = assess(pos('Buy', 2), [ord('Sell', 'Stop Loss', { 'Stop Price': '28080' })]);
  assert.equal(a[0].hasStop, true);
  assert.equal(a[0].adding.length, 0);
});

test('a buy order on a long would add to it', () => {
  const a = assess(pos('Buy', 1), [ord('Buy', 'Take Profit'), ord('Buy', 'Stop Loss')]);
  assert.equal(a[0].hasStop, false);
  assert.equal(a[0].adding.length, 2);
});

test('no stop is flagged once, after the grace period', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  assert.deepEqual(w.observe(0, pos('Sell', 2), []), []);
  assert.deepEqual(w.observe(10000, pos('Sell', 2), []), []);
  const ev = w.observe(25000, pos('Sell', 2), []);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, 'no-stop');
  assert.equal(ev[0].size, 2);
  assert.deepEqual(w.observe(30000, pos('Sell', 2), []), []);
});

test('an add-to-position order is flagged once per order', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  const ev = w.observe(0, pos('Buy', 1), [ord('Buy', 'Stop Loss')]);
  assert.equal(ev.filter((e) => e.type === 'adds-to-position').length, 1);
  assert.equal(w.observe(5000, pos('Buy', 1), [ord('Buy', 'Stop Loss')]).filter((e) => e.type === 'adds-to-position').length, 0);
});

test('closing records whether a stop ever worked and for how long there was none', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  w.observe(0, pos('Buy', 1), []);
  w.observe(30000, pos('Buy', 1), [ord('Sell', 'Stop Loss')]);
  const ev = w.observe(60000, [], []);
  assert.equal(ev[0].type, 'closed');
  const rec = w.lastClosed('CME_MINI:MNQ1!');
  assert.equal(rec.stopWorked, true);
  assert.equal(rec.noStopSec, 30);
});

test('a trade with no stop at any point closes as stopWorked false', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  w.observe(0, pos('Sell', 2), []);
  w.observe(187000, [], []);
  assert.equal(w.lastClosed('CME_MINI:MNQ1!').stopWorked, false);
});

test('an unreadable order table makes the stop unknown, never "had a stop"', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  w.observe(0, pos('Buy', 1), null);
  w.observe(30000, pos('Buy', 1), null);
  w.observe(40000, [], null);
  assert.equal(w.lastClosed('CME_MINI:MNQ1!').stopWorked, null);
});

test('the state for the Strip names the open position and its stop', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  w.observe(0, pos('Buy', 2), [ord('Sell', 'Stop Loss', { 'Stop Price': '28080' })]);
  const s = w.state(5000);
  assert.equal(s.positions[0].side, 'long');
  assert.equal(s.positions[0].size, 2);
  assert.equal(s.positions[0].hasStop, true);
  assert.equal(s.positions[0].holdSec, 5);
});

test('a close is found by contract root, whatever the symbol spelling', () => {
  const w = createProtectionWatch({ graceMs: 20000, rootOf: (s) => (/MNQ/.test(s) ? 'MNQ' : s) });
  w.observe(0, pos('Buy', 1), []);
  w.observe(54000, [], []);
  assert.equal(w.infoFor('MNQZ6').stopWorked, false);
});

test('a trade still open when its row is written reports what was seen so far', () => {
  const w = createProtectionWatch({ graceMs: 20000, rootOf: (s) => (/MNQ/.test(s) ? 'MNQ' : s) });
  w.observe(0, pos('Buy', 1), []);
  w.observe(30000, pos('Buy', 1), []);
  const i = w.infoFor('MNQZ6');
  assert.equal(i.stopWorked, false);
  assert.equal(i.noStopSec, 30);
});

test('nothing seen for a symbol is unknown', () => {
  const w = createProtectionWatch({ graceMs: 20000 });
  assert.equal(w.infoFor('MGCZ6'), null);
});

test('a market order on its way to filling is not a resting order that would add', () => {
  const a = assess(pos('Buy', 4), [ord('Buy', 'Market'), ord('Sell', 'Stop Loss')]);
  assert.equal(a[0].adding.length, 0);
  assert.equal(a[0].hasStop, true);
});

// ── MT5 add-on 1.1: an empty order table means "no stop" only once the add-on has been seen sending orders ──
test('forex: the stop is unknown until a 1.1 order row has been seen, then an empty table means no stop', () => {
  const { ordersKnown } = require('../protection-watch.js');
  // add-on 1.0 sends no orders at all: an empty table says nothing about a stop
  assert.equal(ordersKnown('forex', false, []), null);
  // the 1.1 add-on has sent an order row at least once: an empty table now means there is no stop
  assert.equal(ordersKnown('forex', true, []).length, 0);
  // a table with rows is always known, and is what proves the add-on sends them
  assert.deepEqual(ordersKnown('forex', false, [{ Symbol: 'EURUSD' }]), [{ Symbol: 'EURUSD' }]);
  // an unreadable table is unknown whatever the add-on can do
  assert.equal(ordersKnown('forex', true, null), null);
  // futures never had this doubt: NinjaTrader always sends its order table
  assert.equal(ordersKnown('futures', false, []).length, 0);
});

test('a 1.1 SL row protects the position: no "no stop" warning, and the stop price is shown', () => {
  const w = createProtectionWatch({ graceMs: 0 });
  const positions = [{ Symbol: 'EURUSD', Side: 'Buy', Qty: '0.02' }];
  const slRow = { Symbol: 'EURUSD', Side: 'Sell', Type: 'Stop Loss', Status: 'Working', 'Stop Price': '1.0995', 'Order ID': 'sl-584893555' };
  w.observe(1000, positions, [slRow]);
  const events = w.observe(60000, positions, [slRow]);
  assert.equal(events.filter((e) => e.type === 'no-stop').length, 0);
  const st = w.state(60000).positions.find((p) => p.symbol === 'EURUSD');
  assert.equal(st.hasStop, true);
  assert.equal(st.stopPrice, 1.0995);
});

// 2026-11-17: on a hedging account a pending sell stop below a long opens a short; it is not the long's stop.
test('a pending stop ENTRY on the closing side is not the position\'s stop', () => {
  const pw = require('../protection-watch');
  const fn = pw.assess;
  const pos = [{ Symbol: 'XAUUSD', Side: 'Buy', Qty: '1' }];
  const entry = [{ Symbol: 'XAUUSD', Side: 'Sell', Type: 'Stop entry', Status: 'Working', 'Stop Price': '3870' }];
  const real = [{ Symbol: 'XAUUSD', Side: 'Sell', Type: 'Stop Loss', Status: 'Working', 'Stop Price': '3870' }];
  assert.equal(fn(pos, entry)[0].hasStop, false);
  assert.equal(fn(pos, real)[0].hasStop, true);
});
