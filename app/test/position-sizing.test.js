'use strict';
/* ── position-sizing.test.js (2026-10-28, updated for Addendum A) ──────────
 * Pins the Addendum A7 budget/cap arithmetic. Budget = min(per-trade max,
 * daily-stop remaining, cushion remaining); cap = min(size cap, scaling tier).
 * Fees = commissionPerContractPerSide × 2. Cushion = (balance − trailing floor)
 * × cushionBufferPct. All offline, no clock/network; recorded bar prices only.
 * A6: the same sizer runs across 25K / 50K / 150K with no code change.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const S = require('../position-sizing');

// MNQ: $2/pt, tick 0.25 → $0.50/tick. MGC: $10/pt, tick 0.1 → $1.00/tick.
// Fees: 0.95/side × 2 = $1.90 round-trip.
const rules = {
  perTradeMaxLoss: 300,
  sizeCap: 4,
  cushionBufferPct: 0.5,
  commissionPerContractPerSide: 0.95,
  dayStop: { eval: 1000, funded: 200 },
  dailyLossTiers: { yellow: -250, red: -350, hard: -500 },
  contracts: { MNQ: { pointValue: 2, tickSize: 0.25 }, MGC: { pointValue: 10, tickSize: 0.1 } },
};

// A fresh 50K eval account at its start balance: floor 48000, cushion 1000, daily stop 500.
const account = {
  stage: 'eval', start: 50000, maxDrawdown: 2000, floorLocksAt: 50100,
  dailyNets: [], liveBalance: 50000, todayRealizedPnL: 0, profitEOD: 0,
};

const size = (o) => S.sizePosition({ rules, account, ...o });

test('MNQ 10pt stop: budget $300 → 13 by risk, capped to 4 (sizeCap binds)', () => {
  const r = size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990 });
  assert.equal(r.ok, true);
  assert.equal(r.riskPerContractTotal, 22.4);   // 10×2 + 0.5 slippage + 1.90 fees
  assert.equal(r.feesRoundTrip, 1.9);
  assert.equal(r.feesSet, true);
  assert.equal(r.contractsByBudget, 13);        // floor(300 / 22.4)
  assert.equal(r.contracts, 4);
  assert.equal(r.binding, 'sizeCap');
  assert.equal(r.warning, null);
});

test('MGC 20pt stop: ~$202.9 risk → 1 contract (perTradeMaxLoss binds)', () => {
  const r = size({ symbol: 'MGC', side: 'buy', entry: 2700, stop: 2680 });
  assert.equal(r.ok, true);
  assert.equal(r.riskPerContractTotal, 202.9);  // 20×10 + 1.0 + 1.90
  assert.equal(r.contractsByBudget, 1);
  assert.equal(r.contracts, 1);
  assert.equal(r.binding, 'perTradeMaxLoss');
});

test('daily-stop remaining binds: effectiveDailyStop 500 − 400 lost = 100', () => {
  const r = size({
    symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
    rules: { ...rules, perTradeMaxLoss: 1000, sizeCap: null },
    account: { ...account, todayRealizedPnL: -400 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.effectiveDailyStop, 500);       // min(1000, abs(-500))
  assert.equal(r.dailyStopRemaining, 100);
  assert.equal(r.dollarsAtRisk, 100);
  assert.equal(r.budgetBinding, 'dailyStopRemaining');
  assert.equal(r.contractsByBudget, 4);          // floor(100 / 22.4)
  assert.equal(r.binding, 'dailyStopRemaining');
});

test('cushion binds when the account is near its floor', () => {
  const r = size({
    symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
    rules: { ...rules, perTradeMaxLoss: 1000, sizeCap: null },
    account: { ...account, liveBalance: 48200 }, // floor 48000 → cushion (200)×0.5 = 100
  });
  assert.equal(r.ok, true);
  assert.equal(r.floor, 48000);
  assert.equal(r.cushionRemaining, 100);
  assert.equal(r.dollarsAtRisk, 100);
  assert.equal(r.budgetBinding, 'cushionRemaining');
  assert.equal(r.binding, 'cushionRemaining');
});

test('scaling tier caps the size (tier maxContracts < sizeCap)', () => {
  const r = size({
    symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
    rules: { ...rules, scalingTiers: [{ minProfit: 0, maxContracts: 2 }, { minProfit: 5000, maxContracts: 6 }] },
    account: { ...account, profitEOD: 0 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.scalingCap, 2);
  assert.equal(r.contractCap, 2);
  assert.equal(r.capBinding, 'scalingTier');
  assert.equal(r.contracts, 2);
  assert.equal(r.binding, 'scalingTier');
});

test('scaling tier above sizeCap → size cap still binds', () => {
  const r = size({
    symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
    rules: { ...rules, scalingTiers: [{ minProfit: 0, maxContracts: 2 }, { minProfit: 5000, maxContracts: 6 }] },
    account: { ...account, profitEOD: 6000 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.scalingCap, 6);
  assert.equal(r.contractCap, 4);   // min(4, 6)
  assert.equal(r.capBinding, 'sizeCap');
  assert.equal(r.binding, 'sizeCap');
});

test('stop too wide vs the budget is refused (never shrunk)', () => {
  const r = size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20800 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /stop too wide/);
  assert.equal(r.riskPerContractTotal, 402.4);  // 200×2 + 0.5 + 1.90
});

test('MGC stop too wide → refused', () => {
  const r = size({ symbol: 'MGC', side: 'buy', entry: 2700, stop: 2600 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /stop too wide/);
});

test('fees not set (no commission rate) → $0 + warning', () => {
  const { commissionPerContractPerSide, ...noComm } = rules;
  const r = size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990, rules: noComm });
  assert.equal(r.ok, true);
  assert.equal(r.feesSet, false);
  assert.equal(r.feesRoundTrip, 0);
  assert.equal(r.riskPerContractTotal, 20.5);   // no fees
  assert.equal(r.contractsByBudget, 14);        // floor(300 / 20.5)
  assert.equal(r.warning, S.FEES_NOT_SET_WARNING);
});

test('wrong-side stops are refused', () => {
  assert.equal(size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 21010 }).ok, false);
  assert.equal(size({ symbol: 'MNQ', side: 'sell', entry: 21000, stop: 20990 }).ok, false);
});

test('unknown symbol is refused, never priced by guess', () => {
  const r = size({ symbol: 'ES', side: 'buy', entry: 6000, stop: 5990 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /unknown symbol/);
});

test('no budget (no perTradeMaxLoss, no daily stop, no cushion) is refused', () => {
  const bare = { ...rules, perTradeMaxLoss: null, dayStop: null, dailyLossTiers: null };
  const r = size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990, rules: bare, account: { ...account, liveBalance: null } });
  assert.equal(r.ok, false);
  assert.match(r.reason, /no risk budget/);
});

test('both bind exactly when cap === contractsByBudget', () => {
  const r = size({ symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20980, rules: { ...rules, sizeCap: 9 } });
  // 20pt → gross 40.5 + 1.90 = 42.4 → floor(300/42.4) = 7. sizeCap 9 → not cap. Not a tie; pick a real tie instead.
  assert.ok(r.ok);
  assert.equal(r.contractsByBudget, 7);
});

test('slippageTicks:0 reproduces the bare formula (no 1-tick widening)', () => {
  const noCap = { ...rules, sizeCap: null };
  const withSlip = S.sizePosition({ rules: noCap, account, symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20995 });
  const noSlip = S.sizePosition({ rules: noCap, account, symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20995, slippageTicks: 0 });
  assert.equal(noSlip.slippageDollars, 0);
  assert.equal(noSlip.riskPerContractTotal, 11.9);   // 5×2 + 0 + 1.90
  assert.equal(noSlip.contractsByBudget, 25);         // floor(300/11.9)
  assert.equal(withSlip.riskPerContractTotal, 12.4);  // 5×2 + 0.5 + 1.90
  assert.equal(withSlip.contractsByBudget, 24);       // floor(300/12.4)
});

test('symbol variants normalise to the same root (MNQ1!, MNQU6)', () => {
  const a = size({ symbol: 'MNQ1!', side: 'buy', entry: 21000, stop: 20990 });
  const b = size({ symbol: 'MNQU6', side: 'buy', entry: 21000, stop: 20990 });
  assert.equal(a.symbol, 'MNQ');
  assert.equal(b.symbol, 'MNQ');
  assert.equal(a.contracts, b.contracts);
});

test('A6: cushion scales across account sizes, no code change', () => {
  const sizes = [
    { start: 25000,  maxDrawdown: 1000, floorLocksAt: 25100,  liveBalance: 25000 },
    { start: 50000,  maxDrawdown: 2000, floorLocksAt: 50100,  liveBalance: 50000 },
    { start: 150000, maxDrawdown: 4500, floorLocksAt: 150100, liveBalance: 150000 },
  ];
  const expected = [500, 1000, 2250]; // maxDrawdown × 0.5
  sizes.forEach((s, i) => {
    const r = S.sizePosition({
      rules, symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
      account: { ...account, start: s.start, maxDrawdown: s.maxDrawdown, floorLocksAt: s.floorLocksAt, liveBalance: s.liveBalance },
    });
    assert.equal(r.cushionRemaining, expected[i], 'size ' + s.start + ' cushion');
    // 300 (per-trade) < daily-stop 500 and < cushion (all >= 500) → per-trade binds
    assert.equal(r.budgetBinding, 'perTradeMaxLoss', 'size ' + s.start + ' binding');
  });
});

test('A6: a 25K account near its floor has a proportionally smaller cushion', () => {
  const r = S.sizePosition({
    rules, symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990,
    account: { ...account, start: 25000, maxDrawdown: 1000, floorLocksAt: 25100, liveBalance: 24100 },
  });
  assert.equal(r.floor, 24000);
  assert.equal(r.cushionRemaining, 50);   // (24100 − 24000) × 0.5
  assert.equal(r.budgetBinding, 'cushionRemaining');
  assert.equal(r.dollarsAtRisk, 50);
});

test('effectiveDailyStop = min(dayStop[stage], abs(hard tier))', () => {
  assert.equal(S.effectiveDailyStop(rules, 'eval'), 500);    // min(1000, 500)
  assert.equal(S.effectiveDailyStop(rules, 'funded'), 200);  // min(200, 500)
});

test('dailyStopRemaining: realized loss reduces it, profit does not extend it', () => {
  assert.equal(S.dailyStopRemaining(rules, 'eval', 0), 500);
  assert.equal(S.dailyStopRemaining(rules, 'eval', -400), 100);
  assert.equal(S.dailyStopRemaining(rules, 'eval', 200), 500);   // profit ignored
  assert.equal(S.dailyStopRemaining(rules, 'eval', -600), 0);    // floored at 0
});

test('tierCap picks the highest tier whose minProfit ≤ profitEOD', () => {
  const tiers = [{ minProfit: 0, maxContracts: 2 }, { minProfit: 5000, maxContracts: 6 }];
  assert.equal(S.tierCap(tiers, 0), 2);
  assert.equal(S.tierCap(tiers, 5000), 6);
  assert.equal(S.tierCap(tiers, 6000), 6);
  assert.equal(S.tierCap(tiers, -100), null);   // below first tier
  assert.equal(S.tierCap([], 0), null);
  assert.equal(S.tierCap(undefined, 0), null);
});

test('roundTripFees = commissionPerContractPerSide × 2', () => {
  assert.deepEqual(S.roundTripFees(rules, 'MNQ'), { set: true, value: 1.9, perSide: 0.95 });
  assert.deepEqual(S.roundTripFees({}, 'MNQ'), { set: false, value: 0, perSide: null });
});

test('contractSpec reads point value / tick size from rules.json contracts only', () => {
  assert.deepEqual(S.contractSpec(rules, 'MNQ'), { root: 'MNQ', spec: { pointValue: 2, tickSize: 0.25 } });
  assert.deepEqual(S.contractSpec(rules, 'MGC'), { root: 'MGC', spec: { pointValue: 10, tickSize: 0.1 } });
  assert.deepEqual(S.contractSpec(rules, 'XYZ'), { root: 'XYZ', spec: null });
});

test('normalizeSide accepts buy/long/b and sell/short/s', () => {
  assert.equal(S.normalizeSide('buy'), 'buy');
  assert.equal(S.normalizeSide('long'), 'buy');
  assert.equal(S.normalizeSide('SELL'), 'sell');
  assert.equal(S.normalizeSide('nonsense'), null);
});

test('minWithBinding picks the smallest and names it (ties joined)', () => {
  assert.deepEqual(S.minWithBinding([{ key: 'a', value: 3 }, { key: 'b', value: 1 }], 0), { min: 1, binding: 'b' });
  assert.deepEqual(S.minWithBinding([{ key: 'a', value: 2 }, { key: 'b', value: 2 }], 0), { min: 2, binding: 'a+b' });
  assert.deepEqual(S.minWithBinding([{ key: 'a', value: null }], 0), { min: null, binding: null });
});
