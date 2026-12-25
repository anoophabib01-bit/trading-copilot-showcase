// node --test test/hedged-positions.test.js
// R7 finding 16 (2026-11-23, habib22's forex desk on an MT5 HEDGING account). Two XAUUSD buys of 1 lot each
// (tickets 2112472274 and 2112472422) were open together:
//   - the IN TRADE strip and the trade card said "Long 1 XAUUSD" while the cloud held both and Jessi said 2 lots;
//   - both closed in the same second (-366.00 and -394.00), and the chat showed the -$366 close card TWICE and
//     never the -$394 one.
// On a hedging account the MT5 add-on keys each position "SYMBOL#ticket" (PPPositionKey), so the desk saw two
// different "symbols" of 1 lot each. The oversize guard folded them the same way, so it under-stated size too.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { netPosition, positionSymbol } = require('../oversize-guard');
const { diffPositions } = require('../position-events');
const { pickReceiptRow } = require('../trade-receipt');
const { summarize, cardTitle } = require(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/position-summary.js'));

// The rows the desk's adapter builds from the bridge on R7 (Symbol = the add-on's position key).
const one = [{ Symbol: 'XAUUSD#2112472274', Side: 'Long', Qty: '1' }];
const two = [{ Symbol: 'XAUUSD#2112472274', Side: 'Long', Qty: '1' }, { Symbol: 'XAUUSD#2112472422', Side: 'Long', Qty: '1' }];

test('positionSymbol drops a hedging ticket and leaves every other symbol alone', () => {
  assert.equal(positionSymbol('XAUUSD#2112472274'), 'XAUUSD');
  assert.equal(positionSymbol('MNQZ6'), 'MNQZ6');
  assert.equal(positionSymbol('US100.cash'), 'US100.cash');
  assert.equal(positionSymbol('EUR#USD'), 'EUR#USD', 'only a trailing #digits is a ticket');
  assert.equal(positionSymbol(''), '');
  assert.equal(positionSymbol(null), '');
});

test('the oversize guard sums two hedged positions on one symbol: 2 lots, not 1', () => {
  const n = netPosition(two);
  assert.equal(n.size, 2);
  assert.equal(n.side, 'LONG');
  assert.equal(n.symbol, 'XAUUSD');
  assert.equal(n.rowCount, 2);
});

test('a hedged long and short on one symbol is a hedge: blank side, so the guard names no direction', () => {
  const n = netPosition([{ Symbol: 'XAUUSD#1', Side: 'Long', Qty: '1' }, { Symbol: 'XAUUSD#2', Side: 'Short', Qty: '1' }]);
  assert.equal(n.side, '');
  assert.equal(n.mixedSides, true);
});

test('IN TRADE: the second hedged buy SCALES the trade to 2, it does not open a second 1-lot trade', () => {
  assert.deepEqual(diffPositions(one, two), [{ kind: 'scaled', symbol: 'XAUUSD', side: 'long', qty: 2, prevQty: 1 }]);
});

test('IN TRADE: both hedged positions closing in one second is ONE close of the trade', () => {
  assert.deepEqual(diffPositions(two, []), [{ kind: 'closed', symbol: 'XAUUSD', side: 'long', qty: 0, prevQty: 2 }]);
});

test('netting accounts and NinjaTrader read exactly as before', () => {
  assert.deepEqual(diffPositions([], [{ Symbol: 'MNQZ6', Side: 'Buy', Qty: '2' }]), [{ kind: 'opened', symbol: 'MNQZ6', side: 'buy', qty: 2, prevQty: 0 }]);
  assert.equal(netPosition([{ Symbol: 'MGCZ6', Side: 'Buy', Qty: '4' }]).symbol, 'MGCZ6');
});

// The two day rows R7 wrote (same size, same exit second), and the two close records that each asked for a card.
const rows = [
  { t: 1000, x: 2000000, size: 1, pnl: -366 },
  { t: 1500, x: 2000400, size: 1, pnl: -394 },
];

test('close card: each close finds ITS OWN row when two same-size trades close in one second', () => {
  assert.equal(pickReceiptRow(rows, { exitAt: 2000000, size: 1, pnl: -366 }).pnl, -366);
  assert.equal(pickReceiptRow(rows, { exitAt: 2000000, size: 1, pnl: -394 }).pnl, -394, 'was -366 again: the card twice');
});

test('close card: a single match is used as before, and no match is still no card', () => {
  assert.equal(pickReceiptRow([rows[0]], { exitAt: 2000500, size: 1, pnl: -365.5 }).pnl, -366, 'P&L is a tie-break, not a filter');
  assert.equal(pickReceiptRow(rows, { exitAt: 2000000, size: 3, pnl: -366 }), undefined);
  assert.equal(pickReceiptRow(rows, { exitAt: 9000000, size: 1, pnl: -366 }), undefined);
  assert.equal(pickReceiptRow([], { exitAt: 2000000, size: 1 }), undefined);
});

test('close card: with no P&L on the record the first match is kept (the old behaviour)', () => {
  assert.equal(pickReceiptRow(rows, { at: 2000000, size: 1 }).pnl, -366);
});

test('trade card: two hedged 1-lot buys read as LONG 2 XAUUSD, sized 2', () => {
  const s = summarize([
    { symbol: 'XAUUSD#2112472274', side: 'long', size: 1, hasStop: true, holdSec: 300 },
    { symbol: 'XAUUSD#2112472422', side: 'long', size: 1, hasStop: false, holdSec: 200 },
  ]);
  assert.equal(s.size, 2);
  assert.equal(s.count, 1);
  assert.equal(s.hasStop, false, 'one of the two has no stop: not protected');
  assert.equal(s.noStopHoldSec, 200);
  assert.equal(s.holdSec, 300);
  assert.equal(cardTitle(s), 'TRADE · LONG 2 XAUUSD');
});

test('trade card: a hedged long and short on one symbol stay two lines', () => {
  const s = summarize([
    { symbol: 'XAUUSD#1', side: 'long', size: 1, hasStop: true },
    { symbol: 'XAUUSD#2', side: 'short', size: 1, hasStop: true },
  ]);
  assert.equal(s.count, 2);
  assert.equal(cardTitle(s), 'TRADE · 2 POSITIONS · XAUUSD LONG 1, XAUUSD SHORT 1');
});
