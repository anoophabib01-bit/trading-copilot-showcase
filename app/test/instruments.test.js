'use strict';
// ── instruments.test.js (2026-09-29) ───────────────────────────────────────
// Item 4. Every dollar figure the app shows depends on this table, and the
// failure mode is not a slightly wrong number — it is a confident one. Put a
// trader on ES with MNQ's multiplier and every P&L, stop and loss tier is out
// by 25x; on CL, by 500x.
//
// The tests that matter most here are the REFUSALS: an unknown symbol and a
// non-USD-quoted pair must produce null rather than a plausible number.

const { test } = require('node:test');
const assert = require('node:assert');

const I = require('../instruments.js');
const tvFeed = require('../tv-broker-feed.js');

// ── symbol parsing ─────────────────────────────────────────────────────────

test('contractRoot handles dated, continuous and exchange-prefixed symbols', () => {
  assert.strictEqual(I.contractRoot('MNQU6'), 'MNQ');
  assert.strictEqual(I.contractRoot('MNQ1!'), 'MNQ');
  assert.strictEqual(I.contractRoot('CME_MINI:MNQ1!'), 'MNQ');
  assert.strictEqual(I.contractRoot('MGCQ6'), 'MGC');
  assert.strictEqual(I.contractRoot(''), '');
});

test('contractRoot agrees with tv-broker-feed on the dated form', () => {
  // Two implementations of the same parse is exactly the drift this repo keeps
  // getting bitten by. They must not disagree on the form that matters.
  for (const sym of ['MNQU6', 'MGCQ6', 'ESZ5', 'MNQ', 'CL']) {
    assert.strictEqual(I.contractRoot(sym), tvFeed.contractRoot(sym), sym + ' parses differently in the two modules');
  }
});

// ── futures economics ──────────────────────────────────────────────────────

test('the verified MNQ figure is unchanged', () => {
  assert.strictEqual(I.pointValue('MNQU6'), 2);
  assert.strictEqual(I.tickSize('MNQ'), 0.25);
  assert.strictEqual(I.tickValue('MNQ'), 0.5, '$0.50/tick — 117/117 realized values matched this');
  assert.strictEqual(I.specFor('MNQ').evidence, 'empirical');
});

test('the contracts a second user is most likely to trade are priced', () => {
  assert.strictEqual(I.tickValue('ES'), 12.5);
  assert.strictEqual(I.tickValue('MES'), 1.25);
  assert.strictEqual(I.tickValue('NQ'), 5);
  assert.strictEqual(I.tickValue('MGC'), 1);
  assert.strictEqual(I.tickValue('GC'), 10);
  assert.strictEqual(I.tickValue('CL'), 10);
  assert.strictEqual(I.tickValue('MCL'), 1);
});

test('tick value is DERIVED, so the table cannot contradict itself', () => {
  for (const root of I.knownSymbols()) {
    const s = I.specFor(root);
    assert.strictEqual(I.tickValue(root), Math.round(s.pointValue * s.tickSize * 100) / 100, root);
  }
});

test('REFUSAL: an unknown contract is not priced at all', () => {
  assert.strictEqual(I.pointValue('ZZZ'), null);
  assert.strictEqual(I.specFor('ZZZ'), null);
  assert.strictEqual(I.grossPnl({ symbol: 'ZZZ', entry: 100, exit: 101, size: 1, side: 'BUY' }), null);
  assert.match(I.describe('ZZZ'), /NOT PRICEABLE/);
});

test('P&L is right for the contract, not for MNQ', () => {
  // The same 1-point move, four contracts, four very different dollar figures.
  const one = { entry: 100, exit: 101, size: 1, side: 'BUY' };
  assert.strictEqual(I.grossPnl(Object.assign({ symbol: 'MNQ' }, one)), 2);
  assert.strictEqual(I.grossPnl(Object.assign({ symbol: 'ES' }, one)), 50);
  assert.strictEqual(I.grossPnl(Object.assign({ symbol: 'GC' }, one)), 100);
  assert.strictEqual(I.grossPnl(Object.assign({ symbol: 'CL' }, one)), 1000);
});

test('a short is the mirror of a long, and size multiplies', () => {
  assert.strictEqual(I.grossPnl({ symbol: 'MNQ', entry: 20000, exit: 19990, size: 4, side: 'SELL' }), 80);
  assert.strictEqual(I.grossPnl({ symbol: 'MNQ', entry: 20000, exit: 19990, size: 4, side: 'BUY' }), -80);
});

test('an unpriceable trade returns null, never 0 — zero is a real P&L', () => {
  // A scratch trade and a trade we cannot price must not look identical to any
  // caller downstream.
  assert.strictEqual(I.grossPnl({ symbol: 'MNQ', entry: 100, exit: 100, size: 1, side: 'BUY' }), 0);
  assert.strictEqual(I.grossPnl({ symbol: 'MNQ', entry: 100, exit: null, size: 1, side: 'BUY' }), null);
});

test('stop distance and dollar risk are inverses of each other', () => {
  // 4 MNQ contracts, $300 of risk -> 37.5 points; and back again.
  const pts = I.priceDistanceForDollars('MNQ', 300, 4);
  assert.strictEqual(pts, 37.5);
  assert.strictEqual(I.dollarsPerMove('MNQ', pts, 4), 300);
});

// ── commission ─────────────────────────────────────────────────────────────

test('commission falls back to the single proved rate in rules.json', () => {
  const rules = { commissionPerContractPerSide: 0.95 };
  assert.strictEqual(I.commissionPerSide('MNQ', rules), 0.95);
  assert.strictEqual(I.commissionForTrade('MNQ', 4, rules), 7.6, '0.95 x 2 sides x 4 contracts');
});

test('a per-symbol override is honoured without disturbing the base rate', () => {
  // The $0.95 was proved against a broker export to the cent and is load-bearing
  // for this account's history. A gold-specific rate must not require editing it.
  const rules = { commissionPerContractPerSide: 0.95, commissionBySymbol: { MGC: 1.24 } };
  assert.strictEqual(I.commissionPerSide('MGCQ6', rules), 1.24);
  assert.strictEqual(I.commissionPerSide('MNQU6', rules), 0.95);
});

test('no configured rate means no commission figure, not a free trade', () => {
  assert.strictEqual(I.commissionPerSide('MNQ', {}), null);
  assert.strictEqual(I.commissionForTrade('MNQ', 4, {}), null);
});

// ── forex and crypto ───────────────────────────────────────────────────────

test('a standard lot on a USD-quoted major is $10 a pip', () => {
  assert.strictEqual(I.pipValueUSD('EURUSD', 1), 10);
  assert.strictEqual(I.pipValueUSD('GBPUSD', 0.1), 1, 'a mini lot is $1');
  assert.strictEqual(I.pipValueUSD('EUR/USD', 1), 10, 'slashed form parses');
  assert.strictEqual(I.pipValueUSD('EURUSD.raw', 1), 10, 'broker suffix parses');
});

test('REFUSAL: a pair not quoted in USD gets no dollar figure', () => {
  // USDJPY's pip is worth about $0.67, not $10. Returning the raw quote-currency
  // number would under-report risk on every yen cross by roughly 150x, so the
  // only honest answer without a live rate is none.
  assert.strictEqual(I.pipValueUSD('USDJPY', 1), null);
  assert.strictEqual(I.pipValueUSD('USDCAD', 1), null);
  assert.strictEqual(I.fxGrossPnl({ symbol: 'USDJPY', entry: 150, exit: 151, lots: 1, side: 'BUY' }), null);
});

test('the JPY pip size is 0.01, not 0.0001 — the classic 100x error', () => {
  assert.strictEqual(I.fxSpecFor('USDJPY').pipSize, 0.01);
  assert.strictEqual(I.fxSpecFor('EURUSD').pipSize, 0.0001);
});

test('position sizing from a percent limit, which is how forex firms bite', () => {
  // A 3% daily loss on $100,000 is $3,000. Over a 25-pip stop on EURUSD that is
  // 12 standard lots. Getting this wrong is how a trader breaches on one trade.
  assert.strictEqual(I.lotsForRisk('EURUSD', 3000, 25), 12);
  assert.strictEqual(I.lotsForRisk('EURUSD', 1000, 20), 5);
  assert.strictEqual(I.lotsForRisk('USDJPY', 3000, 25), null, 'refuses without a conversion rate');
});

test('forex P&L multiplies by contract size, not by a point value', () => {
  // 1 lot EURUSD, 50 pips = $500.
  assert.strictEqual(I.fxGrossPnl({ symbol: 'EURUSD', entry: 1.0800, exit: 1.0850, lots: 1, side: 'BUY' }), 500);
  assert.strictEqual(I.fxGrossPnl({ symbol: 'EURUSD', entry: 1.0800, exit: 1.0850, lots: 1, side: 'SELL' }), -500);
});

// ── the join to firm-rules ─────────────────────────────────────────────────

test('marketOf places a symbol in one of the three prop-firm categories', () => {
  assert.strictEqual(I.marketOf('MNQ1!'), 'futures');
  assert.strictEqual(I.marketOf('CME_MINI:MNQ1!'), 'futures');
  assert.strictEqual(I.marketOf('ESZ5'), 'futures');
  assert.strictEqual(I.marketOf('EURUSD'), 'forex');
  assert.strictEqual(I.marketOf('XAUUSD'), 'forex');
  assert.strictEqual(I.marketOf('BTCUSD'), 'crypto');
  assert.strictEqual(I.marketOf('ETHUSD'), 'crypto');
});

test('an unknown symbol belongs to no category rather than to the default one', () => {
  assert.strictEqual(I.marketOf('ZZZ'), null);
  assert.strictEqual(I.marketOf(''), null);
  assert.strictEqual(I.marketOf(null), null);
});

test('every category a pack can declare is one a symbol can resolve to', () => {
  const firmRules = require('../firm-rules.js');
  const reachable = new Set();
  for (const s of ['MNQ', 'EURUSD', 'BTCUSD']) reachable.add(I.marketOf(s));
  for (const m of firmRules.MARKETS) {
    assert.ok(reachable.has(m), 'no symbol in the instrument table resolves to the "' + m + '" category');
  }
});
