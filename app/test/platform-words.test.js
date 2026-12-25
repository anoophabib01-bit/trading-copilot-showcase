// node --test test/platform-words.test.js
// Forex desk F2 Task 2: the platform a trader reads comes from the market profile — "NinjaTrader" on a futures desk
// (wording byte-identical to before), "MetaTrader 5" on a forex desk. A NinjaTrader *procedure* (Control Center,
// NinjaScript, the COT crash) is never relabelled: a forex desk gets MetaTrader 5 steps or no card.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function asForex(fn) {
  const was = process.env.DESK_MARKET;
  process.env.DESK_MARKET = 'forex';
  try { return fn(); } finally { if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was; }
}

test('SW.platformName follows DESK_MARKET at call time', () => {
  const sw = require('../size-words');
  assert.equal(sw.platformName(), 'NinjaTrader 8');
  assert.equal(asForex(() => sw.platformName()), 'MetaTrader 5');
  assert.equal(sw.market(), 'futures');
  assert.equal(asForex(() => sw.market()), 'forex');
});

test('the oversize blind detail and the self-test account line read the platform name', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(s, /\? SW\.platformName\(\) \+ ' is not reachable or the account is not connected in ' \+ SW\.platformName\(\)/);
  assert.match(s, /detail: mcpBridge\.tvConnected \? SW\.platformName\(\) \+ ' connected' : SW\.platformName\(\) \+ ' not connected'/);
  assert.match(s, /feedName: NT8_MODE \? SW\.platformName\(\) : 'TradingView'/);
});

test('fix cards: futures unchanged, forex gets MetaTrader 5 steps, NinjaTrader-only problems get no card', () => {
  const F = require('../fixes');
  const ctx = { account: '1515300855@FTMO-Demo', firm: 'FTMO', connected: ['1515300855@FTMO-Demo'] };
  const futures = F.fixFor('nt8-unreachable', ctx);
  assert.equal(futures.title, "PayoutPartner can't reach NinjaTrader 8");
  const forexCodes = ['nt8-unreachable', 'nt8-account-noconnection', 'nt8-account-missing', 'nt8-connector-quiet', 'positions-blind', 'balance-mismatch'];
  for (const code of forexCodes) {
    const card = asForex(() => F.fixFor(code, ctx));
    assert.ok(card, code + ' has a forex card');
    const text = JSON.stringify(card);
    assert.doesNotMatch(text, /NinjaTrader|NinjaScript|Control Center|Sim101/, code);
  }
  assert.match(JSON.stringify(asForex(() => F.fixFor('nt8-unreachable', ctx))), /MetaTrader 5/);
  for (const code of ['nt8-token', 'nt8-closes']) assert.equal(asForex(() => F.fixFor(code, ctx)), null, code);
});

test('the page feed name follows the profile, TradingView mode unchanged', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-data.js'), 'utf8');
  assert.match(src, /return mode === 'tv' \? 'TradingView' : window\.SizeWords\.platformName\(\);/);
});

test('account radar: futures sentence byte-identical, forex names MetaTrader 5 and its own login menu', () => {
  const R = require('../account-radar');
  const to = { name: 'FTMO', brokerAccount: '1515300855@FTMO-Demo' };
  assert.equal(R.switchMessage({ to, ntAccounts: [], readingNow: null }),
    "Switched to FTMO, but its NinjaTrader 8 account 1515…Demo isn't available in NinjaTrader 8. Add that connection in NinjaTrader 8 (Connections menu), and the app will read it.");
  const fx = asForex(() => R.switchMessage({ to, ntAccounts: [], readingNow: null }));
  assert.equal(fx, "Switched to FTMO, but its MetaTrader 5 account 1515…Demo isn't available in MetaTrader 5. Log in to it in MetaTrader 5 (File > Login to Trade Account), and the app will read it.");
  const off = asForex(() => R.switchMessage({ to, ntAccounts: [{ name: '1515300855@FTMO-Demo', connection: 'Disconnected' }], readingNow: null }));
  assert.match(off, /Log in to it again from File > Login to Trade Account.$/);
  assert.doesNotMatch(off, /NinjaTrader|Connections menu/);
});

// F2 Task 8 (forex check, 2026-11-16): a chart switch said "no contract spec for EURUSD#584880898, so sizing and
// P&L cannot be trusted" on the forex desk. EURUSD has a pip value and forex P&L comes from the deals; only a symbol
// the forex profile cannot price gets a note, in forex words. Futures keeps its sentence.
test('the chart-switch pricing note: futures unchanged, forex asks the forex profile', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(s, /if \(!require\('\.\/instruments'\)\.specFor\(change\.to\)\) notes\.push\('no contract spec for ' \+ root \+ ', so sizing and P&L cannot be trusted'\);/);
  assert.match(s, /if \(marketProfile\.profile\(\)\.pointValue\(change\.to\) == null\) notes\.push\('no pip value for ' \+ marketProfile\.profile\(\)\.rootOf\(root\) \+ ' yet, so sizing cannot be priced \(trades and money still come from the deals\)'\);/);
  assert.equal(asForex(() => require('../market-profile').profile().pointValue('EURUSD#584880898')), 100000, 'EURUSD is priced: no note');
});
