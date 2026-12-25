'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildPpState, brokerNameFromHeader, trustedBrokerBalance } = require('../pp-state.js');
const { rulesForSlot, commissionForTrade } = require('../instruments.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the account name comes from the header object', () => {
  assert.equal(brokerNameFromHeader({ accountId: ' LFE-TEST-01 ', balance: '24,997.00' }), 'LFE-TEST-01');
});

test('a missing header or account id gives no name', () => {
  assert.equal(brokerNameFromHeader(null), null);
  assert.equal(brokerNameFromHeader({ balance: '1' }), null);
  assert.equal(brokerNameFromHeader({ accountId: '  ' }), null);
});

test('server.js reads the name through the helper, not header[0]', () => {
  assert.ok(src.includes('global.__ppBrokerName = ppState.brokerNameFromHeader('));
  assert.ok(!src.includes('result.summary.header[0]'));
});

test('a linked slot trusts the broker balance', () => {
  assert.equal(trustedBrokerBalance({ brokerAccount: 'LFE-TEST-01' }, 'LFE-TEST-01', 24997), 24997);
});

test('a name with extra text around the linked id still matches', () => {
  assert.equal(trustedBrokerBalance({ brokerAccount: 'LFE-TEST-01' }, 'Lucid LFE-TEST-01 USD', 24997), 24997);
});

test('another account never replaces the slot balance', () => {
  assert.equal(trustedBrokerBalance({ brokerAccount: 'LFE-TEST-01' }, 'Sim101', 99995), null);
});

test('an unlinked slot stays on its ledger', () => {
  assert.equal(trustedBrokerBalance({}, 'LFE-TEST-01', 24997), null);
  assert.equal(trustedBrokerBalance(null, 'LFE-TEST-01', 24997), null);
});

test('no name or no balance stays on the ledger', () => {
  assert.equal(trustedBrokerBalance({ brokerAccount: 'LFE-TEST-01' }, null, 24997), null);
  assert.equal(trustedBrokerBalance({ brokerAccount: 'LFE-TEST-01' }, 'LFE-TEST-01', NaN), null);
});

test('buildPpState still exports its original entry', () => {
  assert.equal(typeof buildPpState, 'function');
});

test('a slot fee replaces the default for that account', () => {
  const rules = { commissionPerContractPerSide: 0.95, commissionBySymbol: {} };
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, { commissionPerSide: 0.5 })), 1);
});

test('a slot fee beats a per-symbol default', () => {
  const rules = { commissionPerContractPerSide: 0.95, commissionBySymbol: { MGC: 1.1 } };
  assert.equal(commissionForTrade('MGCZ6', 1, rulesForSlot(rules, { commissionPerSide: 0.5 })), 1);
});

test('a slot per-symbol fee beats its own flat fee (Lucid: MNQ $1, MGC $1.60 round trip)', () => {
  const rules = { commissionPerContractPerSide: 0.95, commissionBySymbol: {} };
  const lucid = { commissionPerSide: 0.5, commissionBySymbol: { MGC: 0.8 } };
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, lucid)), 1);
  assert.equal(commissionForTrade('MGCZ6', 1, rulesForSlot(rules, lucid)), 1.6);
  assert.equal(commissionForTrade('MGCZ6', 1, rulesForSlot(rules, { commissionBySymbol: { MGC: 0.8 } })), 1.6);
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, { commissionBySymbol: { MGC: 0.8 } })), 1.9);
  assert.equal(commissionForTrade('MGCZ6', 1, rulesForSlot(rules, { commissionPerSide: 0.5, commissionBySymbol: { MGC: -1 } })), 1);
});

test('a slot without a fee keeps the default, and rules are not mutated', () => {
  const rules = { commissionPerContractPerSide: 0.95 };
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, {})), 1.9);
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, null)), 1.9);
  rulesForSlot(rules, { commissionPerSide: 0.5 });
  assert.equal(rules.commissionPerContractPerSide, 0.95);
});

test('an invalid slot fee is ignored', () => {
  const rules = { commissionPerContractPerSide: 0.95 };
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, { commissionPerSide: -1 })), 1.9);
  assert.equal(commissionForTrade('MNQZ6', 1, rulesForSlot(rules, { commissionPerSide: 'x' })), 1.9);
});

test('getActiveRules applies the active slot fee before the stage rules', () => {
  const at = src.indexOf('function getActiveRules(');
  // Read to the end of the function, not a fixed 1400 characters: the style
  // and firm pack overlays (2026-11-03) made the body longer.
  const body = src.slice(at, src.indexOf('function saveRules(', at));
  assert.ok(body.includes('applyStageRules(rulesForSlot(merged,'));
});

// ── 30 Nov 2026, habib22 Sim101: a practice account pays no commission ──────
const { commissionPerSide, isPracticeAccount } = require('../instruments.js');
const tvBrokerFeed = require('../tv-broker-feed.js');
const dayRollup = require('../core/day-rollup.js');
const FEES = { commissionPerContractPerSide: 0.59, commissionBySymbol: { MGC: 0.8 } };

test('NinjaTrader practice accounts are practice; prop accounts are not', () => {
  for (const a of ['Sim101', 'sim102', 'Playback101', 'Backtest']) assert.equal(isPracticeAccount(a), true, a);
  for (const a of ['LFE0501234', 'APEX-12345-01', 'TDFY1234', 'MFFUEV123', '', null, 'Sim101 copy']) assert.equal(isPracticeAccount(a), false, String(a));
});

test('a practice account has no commission, even for a per-symbol fee or its own slot fee', () => {
  const r = rulesForSlot(FEES, { brokerAccount: 'Sim101', commissionPerSide: 0.5 });
  assert.equal(commissionPerSide('MNQZ6', r), 0);
  assert.equal(commissionPerSide('MGCZ6', r), 0);
  assert.equal(commissionForTrade('MNQZ6', 3, r), 0);
  assert.equal(FEES.commissionPerContractPerSide, 0.59); // not mutated
});

test('a prop account keeps the estimate exactly as before', () => {
  assert.equal(commissionPerSide('MNQZ6', rulesForSlot(FEES, { brokerAccount: 'LFE0501234' })), 0.59);
  assert.equal(commissionPerSide('MGCZ6', rulesForSlot(FEES, { brokerAccount: 'LFE0501234' })), 0.8);
  assert.equal(commissionPerSide('MNQZ6', rulesForSlot(FEES, { brokerAccount: 'LFE0501234', commissionPerSide: 0.5 })), 0.5);
});

test('getActiveRules tells rulesForSlot which account NinjaTrader is read from', () => {
  const at = src.indexOf('function getActiveRules(');
  const body = src.slice(at, src.indexOf('function saveRules(', at));
  assert.ok(body.includes('Object.assign({}, activeSlot, { brokerAccount: cfg.nt8Account })'));
});

// The five trades of 30 Nov on Sim101, all MNQ 1 lot long; their net P&L is the balance's.
const NOV30 = [2.5, -40, -3.5, -5, -8.5];
function nov30Day(rules) {
  const comm = commissionPerSide('MNQZ6', rules);
  let rows = [];
  NOV30.forEach((pnl, i) => {
    const t = 1764500000000 + i * 600000, x = t + 120000, ep = 27000.5, xp = ep + pnl / 2;
    // the walk's row (fill prices), then the live writer's row for the same trade merged into it
    rows = tvBrokerFeed.mergeTradeRow(rows, { t, x, size: 1, side: 'LONG', ep, xp, pnl, evidence: 'walk' }, { commissionPerContractPerSide: comm, pointValue: 2 }).rows;
    rows = tvBrokerFeed.mergeTradeRow(rows, { t, x, size: 1, side: 'LONG', ep, xp, pnl, pnlBasis: 'net' }, { commissionPerContractPerSide: comm, pointValue: 2 }).rows;
  });
  return { rows, sum: dayRollup.rollupDay('2026-11-30', rows, { commPerCt: comm * 2 }) };
}

test('Sim101: the day total is the sum of the trades\' net P&L (-54.50, not -55.68)', () => {
  const { rows, sum } = nov30Day(rulesForSlot(FEES, { brokerAccount: 'Sim101' }));
  assert.deepEqual(rows.map((r) => r.pnl), NOV30);
  assert.equal(sum.pnl, -54.5);
  assert.equal(sum.gross, -54.5);
});

test('a prop account still takes the estimated commission off each trade', () => {
  const { rows, sum } = nov30Day(rulesForSlot(FEES, { brokerAccount: 'LFE0501234' }));
  assert.equal(rows[0].pnl, 1.32);
  assert.equal(sum.pnl, -60.4);
});

test('Sim101 cross-check: fills with 0 commission agree with the balance delta', () => {
  const rt = { symbol: 'MNQZ6', side: 'buy', size: 1, entryPrice: 27000.5, exitPrice: 27001.75 };
  const exp = tvBrokerFeed.expectedPnlFromFills(rt, rulesForSlot(FEES, { brokerAccount: 'Sim101' }).commissionPerContractPerSide);
  assert.equal(exp.commission, 0);
  assert.ok(Math.abs(2.5 - exp.net) <= 1.0); // the server's own $1 tolerance
  assert.equal(exp.net, 2.5);
  const prop = tvBrokerFeed.expectedPnlFromFills(rt, rulesForSlot(FEES, { brokerAccount: 'LFE0501234' }).commissionPerContractPerSide);
  assert.equal(Math.round(prop.commission * 100) / 100, 1.18);
});
