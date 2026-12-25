'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { findFeeForCard, applyAction, kSize } = require('../renderer/design/ui_kits/payoutpartner/card-ledger.js');

// The test desk's real ledger shape on 2026-11-20: one open Apex row, everything else closed.
const fees = () => [
  { id: 'fee-1', date: '2026-08-17', firm: 'Tradify', size: '50K', cost: 100, status: 'blown' },
  { id: 'fee-2', date: '2026-09-07', firm: 'Apex', size: '50', cost: 55, status: 'active' },
  { id: 'fee-3', date: '2026-09-18', firm: 'Lucid', size: '50K', cost: 0, status: 'blown' },
];

test('ledger sizes compare in thousands whatever way they were written', () => {
  assert.deepEqual(['50K', '50k', '50', '50000', '150K', '150'].map(kSize), ['50', '50', '50', '50', '150', '150']);
});

test('a row linked to the card wins', () => {
  const f = fees(); f.push({ id: 'fee-9', firm: 'Tradeify', size: '50K', status: 'active', slotId: 's3' });
  assert.equal(findFeeForCard(f, { slotId: 's3', firm: 'Tradeify', size: '50k' }).fee.id, 'fee-9');
});

test('one open row of the same firm and size is used', () => {
  const r = findFeeForCard(fees(), { slotId: 's2', firm: 'Apex Trader Funding', size: '50k' });
  assert.deepEqual([r.fee.id, r.how], ['fee-2', 'match']);
});

test('a different firm of the same size is never marked', () => {
  const r = findFeeForCard(fees(), { slotId: 's3', firm: 'Tradeify', size: '50k' });
  assert.equal(r.fee, null);
});

test('Tradify and Tradeify are the same firm', () => {
  const f = fees(); f.push({ id: 'fee-5', firm: 'Tradify', size: '50K', status: 'active' });
  assert.equal(findFeeForCard(f, { slotId: 's3', firm: 'Tradeify', size: '50k' }).fee.id, 'fee-5');
});

test('no firm on the card and one open row of that size: used; two: left to the trader', () => {
  assert.equal(findFeeForCard(fees(), { slotId: 's4', size: '50k' }).fee.id, 'fee-2');
  const f = fees(); f.push({ id: 'fee-6', firm: 'Lucid', size: '50K', status: 'active' });
  const r = findFeeForCard(f, { slotId: 's4', size: '50k' });
  assert.equal(r.fee, null);
  assert.deepEqual(r.candidates.map((x) => x.id), ['fee-2', 'fee-6']);
});

test('a breach marks the row BLOWN and links it to the card', () => {
  const r = applyAction({ fees: fees(), payouts: [] }, { action: 'breached', card: { slotId: 's2', name: 'Apex 50', firm: 'Apex', size: '50k' }, feeId: 'fee-2', today: '2026-11-20' });
  const row = r.data.fees.find((f) => f.id === 'fee-2');
  assert.deepEqual([row.status, row.slotId, r.marked, r.added.length], ['blown', 's2', 'fee-2', 0]);
  assert.match(row.note, /Marked BLOWN from the account card on 2026-11-20/);
});

test('a pass marks the eval PASSED and adds the funded account as a new open row', () => {
  const r = applyAction({ fees: fees() }, { action: 'cleared', card: { slotId: 's2', name: 'Apex 50', firm: 'Apex', size: '50k' }, feeId: 'fee-2', activationFee: 130, today: '2026-11-20', idSeed: 100 });
  assert.equal(r.data.fees.find((f) => f.id === 'fee-2').status, 'passed');
  const funded = r.data.fees.find((f) => f.id === r.added[0]);
  assert.deepEqual([funded.status, funded.cost, funded.slotId, funded.firm, funded.date], ['funded', 130, 's2', 'Apex', '2026-11-20']);
  // and the next action on this card finds the funded row by its link
  assert.equal(findFeeForCard(r.data.fees, { slotId: 's2', firm: 'Apex', size: '50k' }).fee.id, funded.id);
});

test('no row at all: the eval the trader names is added, then marked', () => {
  const r = applyAction({ fees: [] }, { action: 'breached', card: { slotId: 's1', name: 'liucid 25', firm: 'Lucid Trading', size: '25k' }, feeId: null, addEval: 99, today: '2026-11-20', idSeed: 7 });
  assert.equal(r.data.fees.length, 1);
  assert.deepEqual([r.data.fees[0].status, r.data.fees[0].cost, r.data.fees[0].slotId], ['blown', 99, 's1']);
});

test('skipping the ledger changes nothing on a breach', () => {
  const before = { fees: fees(), payouts: [] };
  const r = applyAction(before, { action: 'breached', card: { slotId: 's4' }, feeId: null, addEval: null, today: '2026-11-20' });
  assert.deepEqual([r.marked, r.added.length], [null, 0]);
  assert.deepEqual(r.data.fees, before.fees);
});

test('the page wires the card actions to the ledger and lands Accounts on the cost ledger', () => {
  const fs = require('fs'); const path = require('path');
  const ui = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
  const html = fs.readFileSync(path.join(ui, 'Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('card-ledger.js') > 0 && html.indexOf('card-ledger.js') < html.indexOf('live-ws.js'));
  assert.match(html, /window\.PPLiveAct\.acctCleared\(row,Object\.assign\(\{\},ch,\{activationFee:f\}\)\)/);
  assert.match(html, /window\.PPLiveAct\.acctBreached\(row,ch\)/);
  assert.match(html, /Payout goal'\+\(row\.firm/);
  const ws = fs.readFileSync(path.join(ui, 'live-ws.js'), 'utf8');
  assert.match(ws, /_ledgerFor: function \(row, action, choice\)/);
  assert.match(ws, /stage: 'funded', firm: row\.firm \|\| null, firmPackId: null/);
  const clean = fs.readFileSync(path.join(ui, 'Clean.jsx'), 'utf8');
  assert.match(clean, /const \[ledger,setLedger\]=React\.useState\(true\)/);
  assert.match(clean, /getElementById\('pp-cost-ledger'\)/);
});
