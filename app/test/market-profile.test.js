// node --test test/market-profile.test.js
// Forex desk F1: every futures fact the desk uses comes from one market profile. F1 adds no forex behaviour:
// the profile's futures values must be exactly today's, and any DESK_MARKET that is not "forex" is a futures desk.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const instruments = require('../instruments');
const rules = require('../rules.json');
const mp = require('../market-profile');

test('DESK_MARKET unset, empty, misspelled or "Futures" is a futures desk; only "forex" (any case, spaces) is forex', () => {
  for (const env of [{}, { DESK_MARKET: '' }, { DESK_MARKET: 'fx' }, { DESK_MARKET: 'Futures' }, { DESK_MARKET: 'forexx' }]) {
    assert.equal(mp.marketOf(env), 'futures', JSON.stringify(env));
  }
  assert.equal(mp.marketOf({ DESK_MARKET: ' Forex ' }), 'forex');
});

// F2 supersedes F1's "a forex desk still gets the futures profile" pin (ruling, F2 Task 1).
test('F2: DESK_MARKET=forex gets the forex profile; anything else stays futures', () => {
  assert.equal(mp.profile({ DESK_MARKET: 'forex' }).market, 'forex');
  assert.equal(mp.profile({ DESK_MARKET: 'fx' }).market, 'futures');
});

test('size words: 1 contract, otherwise contracts', () => {
  const p = mp.profile({});
  assert.equal(p.sizeUnit(1), 'contract');
  assert.equal(p.sizeUnit(2), 'contracts');
  assert.equal(p.sizeUnit(0), 'contracts');
  assert.equal(p.sizeUnitPlural, 'contracts');
});

test('money facts are the same numbers instruments.js gives today', () => {
  const p = mp.profile({});
  assert.equal(p.pointValue('MNQ'), 2);
  assert.equal(p.pointValue('MGC'), 10);
  // NinjaTrader's "MNQ 12-26" and forex symbols: whatever instruments.js says today (null for both on 2026-11-16).
  for (const s of ['MNQ', 'MGC', 'MNQZ6', 'CME_MINI:MNQ1!', 'MNQ 12-26', 'MGC 12-26', 'EURUSD']) {
    assert.equal(p.pointValue(s), instruments.pointValue(s), s);
    assert.equal(p.tickSize(s), instruments.tickSize(s), s);
    assert.equal(p.tickValue(s), instruments.tickValue(s), s);
    assert.equal(p.commissionPerSide(s, rules), instruments.commissionPerSide(s, rules), s);
  }
  assert.equal(p.pointValue('EURUSD'), null);
  assert.equal(p.dollarsPerMove('MNQ', 10, 3), instruments.dollarsPerMove('MNQ', 10, 3));
});

test('fixed futures facts', () => {
  const p = mp.profile({});
  assert.deepEqual(p.defaultSymbols, ['MNQ', 'MGC']);
  assert.equal(p.platform, 'nt8');
  assert.equal(p.firmCategory, 'futures');
  assert.equal(p.dayEndsET, '18:00');
  assert.deepEqual(p.features, { tradingView: true, backtest: true, autonomy: true, csvImport: true, ntMarketData: true, telegram: true });
});

test('a futures desk reads every NinjaTrader account name and no MetaTrader account', () => {
  const p = mp.profile({});
  for (const name of ['Sim101', 'APEX-12345', 'TDFYG5010', '12345678', 'LFE02565903500001']) assert.equal(p.readsAccount(name), true, name);
  assert.equal(p.readsAccount('1515300855@FTMO-Demo'), false);
  assert.equal(p.readsAccount('odd', 'mt5'), false);
  assert.equal(p.readsAccount('odd', 'mt4'), false);
});

test('the profile is frozen and the page copy is plain JSON', () => {
  const p = mp.profile({});
  assert.ok(Object.isFrozen(p));
  assert.ok(Object.isFrozen(p.defaultSymbols));
  assert.ok(Object.isFrozen(p.features));
  const c = mp.clientProfile(p);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c);
  assert.deepEqual(Object.keys(c).sort(), ['dayEndsET', 'defaultSymbols', 'features', 'market', 'platformName', 'sizeStep', 'sizeUnitPlural', 'sizeUnitSingular']);
});

// ── F2: the forex profile (plan 2026-11-16-forex-desk-f2, Task 1) ─────────────────────────────────────────────────
const fx = () => mp.profile({ DESK_MARKET: 'forex' });

test("futures gains the new fields with today's meaning", () => {
  const p = mp.profile({});
  assert.equal(p.platformName, 'NinjaTrader 8'); // Anoop, SERIOUS 2026-11-19
  assert.equal(p.sizeStep, 1);
  assert.equal(p.balanceFrom, 'netliq');
  const winter = Date.UTC(2026, 10, 19, 12, 0), summer = Date.UTC(2026, 6, 15, 12, 0);
  assert.equal(p.rolloverMinIST(undefined, winter), 270, 'the firm session opens 18:00 EST = 04:30 IST');
  assert.equal(p.rolloverMinIST(undefined, summer), 210, 'and 18:00 EDT = 03:30 IST');
  assert.equal(p.rolloverMinIST(120, winter), 270, 'futures never follows a broker clock');
  for (const n of [1, 3]) assert.equal(p.isValidSize(n), true, String(n));
  for (const n of [0, 0.5, -1, NaN]) assert.equal(p.isValidSize(n), false, String(n));
  assert.equal(p.rootOf('MNQZ6'), instruments.contractRoot('MNQZ6'));
});

test('forex: lots, MetaTrader 5, CashValue balance, every futures-only feature off', () => {
  const p = fx();
  assert.equal(p.platform, 'mt5');
  assert.equal(p.platformName, 'MetaTrader 5');
  assert.equal(p.sizeUnit(1), 'lot');
  assert.equal(p.sizeUnit(0.02), 'lots');
  assert.equal(p.sizeUnit(2), 'lots');
  assert.equal(p.sizeUnitPlural, 'lots');
  assert.equal(p.sizeStep, 0.01);
  assert.equal(p.balanceFrom, 'cash');
  assert.deepEqual(p.defaultSymbols, ['XAUUSD', 'US100', 'EURUSD']);
  assert.equal(p.firmCategory, 'forex');
  assert.equal(p.dayEndsET, '17:00', 'bars roll at the New York close (spike 2026-11-16: null crashed the forex desk)');
  assert.deepEqual(p.features, { tradingView: false, backtest: false, autonomy: false, csvImport: false, ntMarketData: false, telegram: false });
  assert.ok(Object.isFrozen(p) && Object.isFrozen(p.features) && Object.isFrozen(p.defaultSymbols));
});

test('forex lots are 0.01 steps, kept exactly', () => {
  const p = fx();
  for (const n of [0.01, 0.02, 0.1, 1.25, 3]) assert.equal(p.isValidSize(n), true, String(n));
  for (const n of [0, 0.005, 0.015, -0.01, NaN]) assert.equal(p.isValidSize(n), false, String(n));
});

test('forex day rolls at broker midnight, in IST minutes', () => {
  const p = fx();
  assert.equal(p.rolloverMinIST(120), 210);  // FTMO winter: 22:00 UTC = 03:30 IST
  assert.equal(p.rolloverMinIST(180), 150);  // broker summer time: 21:00 UTC = 02:30 IST
  assert.equal(p.rolloverMinIST(0), 330);    // a UTC broker: 05:30 IST
  const nyClose = require('../core/day-rollup').nyRolloverMinIST(Date.now(), 17);
  assert.equal(p.rolloverMinIST(), nyClose, 'no broker clock known yet: the New York close (17:00 ET), broker midnight on GMT+2/+3 servers');
  assert.ok(nyClose === 210 || nyClose === 150, 'that is 03:30 IST (US winter) or 02:30 IST (US summer)');
});

test('forex money: the deal carries commission; pip money only where the dollar value is certain', () => {
  const p = fx();
  assert.equal(p.commissionPerSide('EURUSD', rules), 0);
  assert.equal(p.pointValue('EURUSD'), 100000);
  assert.equal(p.pointValue('EURUSD.raw'), 100000);
  assert.equal(p.tickSize('EURUSD'), 0.0001);
  assert.equal(p.tickValue('EURUSD'), 10);
  assert.equal(p.dollarsPerMove('EURUSD', 0.0010, 0.1), 10);
  // Anoop 2026-11-16: XAUUSD and US100 cannot be priced until MT5 add-on 1.1 reports the contract size; a quote
  // in anything but USD needs a live rate (Review Focus 5).
  for (const s of ['XAUUSD', 'US100', 'US100.cash', 'USDJPY', 'EURGBP']) {
    assert.equal(p.pointValue(s), null, s);
    assert.equal(p.tickValue(s), null, s);
    assert.equal(p.dollarsPerMove(s, 1, 1), null, s);
  }
});

test("forex symbol roots: broker suffixes and the adapter's per-ticket names", () => {
  const p = fx();
  const cases = { 'EURUSD#584890305': 'EURUSD', 'EURUSD.raw': 'EURUSD', 'US100.cash': 'US100', 'XAUUSD.r': 'XAUUSD', 'FX:EURUSD': 'EURUSD', 'us100': 'US100' };
  for (const [s, want] of Object.entries(cases)) assert.equal(p.rootOf(s), want, s);
  assert.equal(p.rootOf(''), null);
});

test('forex reads only MetaTrader accounts', () => {
  const p = fx();
  assert.equal(p.readsAccount('1515300855@FTMO-Demo'), true);
  assert.equal(p.readsAccount('odd', 'mt5'), true);
  assert.equal(p.readsAccount('Sim101'), false);
});

test('forex page copy', () => {
  const c = mp.clientProfile(fx());
  assert.equal(c.market, 'forex');
  assert.equal(c.platformName, 'MetaTrader 5');
  assert.equal(c.sizeUnitSingular, 'lot');
  assert.equal(c.sizeUnitPlural, 'lots');
  assert.equal(c.sizeStep, 0.01);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c);
});

// ── MT5 add-on 1.1: the broker's own symbol spec prices what the static table will not ──────────────────────
test('forex: a registered broker spec prices XAUUSD, which the static table refuses', () => {
  const env = { DESK_MARKET: 'forex' };
  const p = mp.profile(env);
  mp.forgetBrokerSpecs();
  assert.equal(p.pointValue('XAUUSD'), null, 'no spec yet: no guessed value');
  mp.registerBrokerSpec('XAUUSD', { contract_size: 100, tick_size: 0.01, tick_value: 1, currency: 'USD' });
  assert.equal(p.pointValue('XAUUSD'), 100);
  assert.equal(p.tickSize('XAUUSD'), 0.01);
  assert.equal(p.tickValue('XAUUSD'), 1);
  assert.equal(p.dollarsPerMove('XAUUSD', 1.5, 0.1), 15);
  mp.forgetBrokerSpecs();
});

test('forex: a broker suffix shares the root, and a non-USD spec is never trusted', () => {
  const p = mp.profile({ DESK_MARKET: 'forex' });
  mp.forgetBrokerSpecs();
  mp.registerBrokerSpec('XAUUSD.raw#5512', { contract_size: 100, tick_size: 0.01, tick_value: 1, currency: 'USD' });
  assert.equal(p.pointValue('XAUUSD'), 100, 'the suffix and the ticket are not part of the symbol');
  mp.forgetBrokerSpecs();
  mp.registerBrokerSpec('US100', { contract_size: 1, tick_size: 0.01, tick_value: 0.9, currency: 'EUR' });
  assert.equal(p.pointValue('US100'), null, 'a spec priced in another currency says nothing about dollars');
  mp.forgetBrokerSpecs();
});

test('forex: a pair the table already prices keeps its pip, not the broker point', () => {
  const p = mp.profile({ DESK_MARKET: 'forex' });
  mp.forgetBrokerSpecs();
  const pipSize = p.tickSize('EURUSD');
  const pipValue = p.tickValue('EURUSD');
  mp.registerBrokerSpec('EURUSD', { contract_size: 100000, tick_size: 0.00001, tick_value: 1, currency: 'USD' });
  assert.equal(p.tickSize('EURUSD'), pipSize, 'MT5 reports a point (0.00001); a pip is what the desk talks in');
  assert.equal(p.tickValue('EURUSD'), pipValue);
  assert.equal(p.pointValue('EURUSD'), 100000);
  mp.forgetBrokerSpecs();
});

test('futures never reads a broker spec', () => {
  const f = mp.profile({});
  mp.registerBrokerSpec('MNQ', { contract_size: 7, tick_size: 9, tick_value: 9, currency: 'USD' });
  assert.equal(f.pointValue('MNQ'), 2, 'the futures table, never the registry');
  mp.forgetBrokerSpecs();
});
