// node --test test/forex-balance.test.js
// Forex desk F2 Task 4: the screen shows MT5's Balance (CashValue) as the balance and equity beside it; every risk
// path (guards, sizing, the fold) keeps reading equity. Futures is unchanged: one broker figure, as today.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState } = require('../pp-state');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const slotCfg = { acctSlots: [{ id: 's1', name: 'FTMO 100K', size: '100K', stage: 'EVAL', brokerAccount: '1515300855@FTMO-Demo' }], activeSlotId: 's1', mode: 'eval' };

test('pp-state carries equity beside the broker balance when it is given', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-fxbal-'));
  // A MetaTrader card is read on a forex desk (R7 finding 13: a futures desk no longer shows one).
  const was = process.env.DESK_MARKET; process.env.DESK_MARKET = 'forex';
  let st;
  try { st = buildPpState(d, slotCfg, { brokerBalance: 100006.54, brokerEquity: 100004.66, rules: {}, mode: 'eval' }); }
  finally { if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was; }
  assert.equal(st.broker.balance, 100006.54);
  assert.equal(st.broker.equity, 100004.66);
  assert.equal(st.accounts[0].balance, 100006.54);
  const fut = buildPpState(d, slotCfg, { brokerBalance: 24940, rules: {}, mode: 'eval' });
  assert.equal(fut.broker.equity, undefined, 'futures: no equity field, the broker block is as before');
});

test('the poll keeps the forex cash figure; pp-state shows it; risk paths keep equity', () => {
  assert.match(SRC, /global\.__ppRawBrokerCash = tvBrokerFeed\.parseBalance\(result\.summary\.header\.cash\);/);
  assert.match(SRC, /function ppDisplayBrokerBalance\(\) \{/);
  const fn = SRC.slice(SRC.indexOf('function ppDisplayBrokerBalance() {'), SRC.indexOf('\n}', SRC.indexOf('function ppDisplayBrokerBalance() {')));
  assert.match(fn, /marketProfile\.profile\(\)\.balanceFrom !== 'cash'\) return ppTrustedBrokerBalance\(\);/);
  // every pp-state build shows the display balance and passes equity on forex
  const builds = SRC.match(/buildPpState\(DATA_DIR, cfg, \{ brokerBalance: [^,]+,/g) || [];
  assert.ok(builds.length >= 3, 'found ' + builds.length + ' pp-state builds');
  for (const b of builds) assert.match(b, /brokerBalance: ppDisplayBrokerBalance\(\),/);
  assert.match(SRC, /brokerBalance: ppDisplayBrokerBalance\(\), brokerEquity: ppTrustedBrokerBalance\(\), brokerBalanceAt: global\.__ppBrokerBalanceAt,/); // /api/pp-state, the main screen
  // risk paths unchanged: liveBalance still reads equity
  assert.match(SRC, /const liveBalance = \(typeof ppTrustedBrokerBalance\(\) === 'number'/);
});

// F2 Task 5: on forex the poll's trades are the deals' positions (deal-trades.js); the balance-at-flat fold no
// longer decides them. Everything after (session log, day record, receipt) reads the same record shape.
test('the poll takes forex trades from the deals right after the fold', () => {
  const at = SRC.indexOf('tvBrokerFeedState = tvBrokerFeed.fold(tvBrokerFeedState, {');
  const after = SRC.slice(at, at + 9000);
  assert.match(after, /if \(marketProfile\.profile\(\)\.market === 'forex' && Array\.isArray\(result\.deals\)\) \{/);
  assert.match(after, /const fx = dealTrades\.dealTrades\(result\.deals\);/);
  assert.match(after, /tvBrokerFeedState\.trades = fx\.closed\.map\(dealTrades\.toFeedRecord\);/);
  assert.match(after, /tvBrokerFeedState\.tradeCount = tvBrokerFeedState\.trades\.length;/);
  assert.ok(after.indexOf('dealTrades.dealTrades(result.deals)') < after.indexOf('const newTrades = tvBrokerFeedState.trades.slice(prevTradesLen);') || after.indexOf('const newTrades') === -1,
    'the deal trades are in place before the new-trade slice');
  assert.match(SRC, /const dealTrades = require\('\.\/deal-trades'\);/);
});
