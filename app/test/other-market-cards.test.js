// node --test test/other-market-cards.test.js
// R7 finding 13 (2026-11-23, A1.3). habib22's FUTURES desk had a card on 53089657@ICMarketsSC-Demo (a MetaTrader 5
// account) named "NinjaTrader 100K · …Demo" and marked Trading (the active card). The bridge has skipped MetaTrader
// accounts on a futures desk since 16 Nov (S1), but cards made by Sync before that split stayed in the desk's saved
// config, and one of them was still the active card. A desk now shows only its own market's cards, never picks another
// market's card as the active one, and moves Trading off one at start-up. Nothing is deleted.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { otherMarketSlotIds } = require('../nt-sync');
const { buildPpState } = require('../pp-state');
const mp = require('../market-profile');

const futures = mp.profile({ DESK_MARKET: 'futures' }).readsAccount;
const forex = mp.profile({ DESK_MARKET: 'forex' }).readsAccount;
const slots = [
  { id: 'ic', name: 'NinjaTrader 100K · …Demo', brokerAccount: '53089657@ICMarketsSC-Demo' },
  { id: 'lfe', name: 'Lucid 50K', brokerAccount: 'LFE02565903500001' },
  { id: 'sim', name: 'Practice', brokerAccount: 'Sim101' },
  { id: 'paper', name: 'Paper card' },
  { id: 'gone', name: 'Old FTMO', brokerAccount: '1515300855@FTMO-Demo', retired: true },
];

test('a futures desk names the MetaTrader cards as the other market; unlinked cards belong to every desk', () => {
  assert.deepEqual(otherMarketSlotIds(slots, futures), ['ic', 'gone']);
});

test('a forex desk names the NinjaTrader cards as the other market', () => {
  assert.deepEqual(otherMarketSlotIds(slots, forex), ['lfe', 'sim']);
});

test('bad input names nothing', () => {
  assert.deepEqual(otherMarketSlotIds(null, futures), []);
  assert.deepEqual(otherMarketSlotIds([null, {}], futures), []);
});

test('Your accounts on a futures desk leaves out the ICMarkets card; slot numbers stay where they were', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-othermkt-'));
  const st = buildPpState(d, { acctSlots: slots.slice(0, 3), activeSlotId: 'lfe' }, { rules: {}, mode: 'eval' });
  assert.deepEqual(st.accounts.map((a) => a.slotId), ['lfe', 'sim']);
  assert.deepEqual(st.accounts.map((a) => a.slot), [2, 3], 'a card keeps its number');
});

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
test('server: start-up moves Trading off another market\'s card, and Sync never picks one', () => {
  assert.match(src, /fixOtherMarketActive\('start-up'\)/);
  assert.match(src, /function fixOtherMarketActive\(why\)/);
  // Sync's "no active card" fallback reads only this market's cards.
  assert.match(src, /slots\.find\(function \(x\) \{ return !x\.retired && x\.brokerAccount && readsHere\(x\.brokerAccount\) && x\.brokerAccount === cfg\.nt8Account; \}\)/);
});
