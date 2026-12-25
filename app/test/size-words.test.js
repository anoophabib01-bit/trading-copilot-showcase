// node --test test/size-words.test.js
// Forex desk F1 Task 6: every size word a trader reads comes from size-words.js (server: the market profile;
// page: window.__ppMarket, futures until the server says otherwise). F1 changes NO wording: the pinned strings
// below were captured from the code before the change (2026-11-16) and must stay byte-identical.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sw = require('../size-words');

test('server: 1 contract, otherwise contracts; the plural on its own', () => {
  assert.equal(sw.sizeWord(1), 'contract');
  assert.equal(sw.sizeWord(3), 'contracts');
  assert.equal(sw.sizeWord(0), 'contracts');
  assert.equal(sw.plural(), 'contracts');
  assert.equal(sw.singular(), 'contract');
});

// Review Focus 4: the page loads before the server sends the profile (or an older server never does).
function inPage(win) {
  const ctx = { window: win };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'size-words.js'), 'utf8'), ctx);
  return win.SizeWords;
}
test('page with no profile from the server behaves as futures', () => {
  const p = inPage({});
  assert.equal(p.sizeWord(1), 'contract');
  assert.equal(p.sizeWord(2), 'contracts');
  assert.equal(p.plural(), 'contracts');
});
test('page reads the profile the server sent, at call time', () => {
  const win = {};
  const p = inPage(win);
  win.__ppMarket = { market: 'futures', sizeUnitPlural: 'contracts' };
  assert.equal(p.plural(), 'contracts');
  assert.equal(p.sizeWord(1), 'contract');
});

test('size-freeze guard wording is unchanged', () => {
  const g = require('../core/size-freeze-guard');
  assert.equal(g.sizeUpAfterLossReading([{ size: 1, pnl: -40 }], 3).reason, 'Size rose to 3 contracts after a -40 loss on 1 contract.');
  assert.equal(g.sizeUpAfterLossReading([{ size: 2, pnl: -90 }], 5).reason, 'Size rose to 5 contracts after a -90 loss on 2 contracts.');
});

test('oversize guard wording is unchanged', () => {
  const o = require('../oversize-guard');
  const C = { enabled: true, sizeCap: 2 };
  const twice = (n) => { const a = o.evaluate({ size: n, side: 'SHORT' }, {}, C, 1000); return o.evaluate({ size: n, side: 'SHORT' }, a.state, C, 6000).reason; };
  assert.equal(twice(3), '3 contracts is over the 2 cap — reducing by 1');
  assert.equal(twice(5), '5 contracts is over the 2 cap — reducing by 3');
});

test('the config payload carries the page profile', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /send\(ws, \{ type: 'config', data: sec\.redactConfig\(cfg\), market: marketProfile\.clientProfile\(marketProfile\.profile\(\)\) \}\)/);
});

test('volume budget wording is unchanged', () => {
  const v = require('../renderer/volume-budget');
  const cfg = { enabled: true, max: 12 };
  assert.equal(v.volumeStatus(3, cfg).text, '3/12 contracts used, 9 left.');
  assert.equal(v.volumeStatus(9, cfg).text, 'VOLUME 75% — 9 of 12 contracts. 3 left. Your green days finished on 10-11 contracts; this is where size starts running.');
  assert.equal(v.volumeStatus(12, cfg).text, 'VOLUME CAP HIT — 12 of 12 contracts used today. Every day you went past this size ended badly (24 and 29 contracts cost you $879 and $572). Done for the day.');
  assert.equal(v.wouldBreach(10, 4, cfg).text, 'That 4-lot would take you to 14 contracts, past your 12 cap. You have 2 left.');
  assert.equal(v.wouldBreach(2, 1, cfg).text, '1-lot takes you to 3/12 contracts.');
  assert.equal(v.volumeStatus(1, {}).text, 'Contracts-per-day cap is off.');
});

// ── F2: the page follows the profile the server sent; the server follows DESK_MARKET ─────────────────────────────
test('page: a forex profile from the server gives lots and MetaTrader 5', () => {
  const win = {};
  const p = inPage(win);
  assert.equal(p.platformName(), 'NinjaTrader 8', 'futures until the server says otherwise');
  win.__ppMarket = { market: 'forex', sizeUnitSingular: 'lot', sizeUnitPlural: 'lots', platformName: 'MetaTrader 5', defaultSymbols: ['XAUUSD', 'US100', 'EURUSD'] };
  assert.equal(p.sizeWord(1), 'lot');
  assert.equal(p.sizeWord(0.02), 'lots');
  assert.equal(p.plural(), 'lots');
  assert.equal(p.pluralCap(), 'Lots');
  assert.equal(p.platformName(), 'MetaTrader 5');
  assert.equal(p.defaultSymbol(), 'XAUUSD');
});

test('parseSize keeps decimals and refuses junk', () => {
  for (const [txt, want] of [['0.01', 0.01], ['0.1', 0.1], ['1.25', 1.25], [' 3 ', 3], ['2 lots', 2]]) assert.equal(sw.parseSize(txt), want, txt);
  for (const txt of ['', 'abc', '-1', '0']) assert.equal(sw.parseSize(txt), null, txt);
  assert.equal(inPage({}).parseSize('0.02'), 0.02);
});

test('server platform name follows the profile', () => {
  assert.equal(sw.platformName(), 'NinjaTrader 8');
});

test('sizeStep: 1 on futures, 0.01 from a forex profile (number inputs take min and step from it)', () => {
  assert.equal(sw.sizeStep(), 1);
  const win = {};
  const p = inPage(win);
  assert.equal(p.sizeStep(), 1);
  win.__ppMarket = { market: 'forex', sizeStep: 0.01 };
  assert.equal(p.sizeStep(), 0.01);
});

// Audit of the live forex desk (2026-11-16), A1 + A2: prices cut to 2 decimals ("1.10 -> 1.10") and money such as
// "-$1.2", "+$2.6", "Avg win $1". One set of formatters for the page: futures output is byte-identical to the old
// fmt/fmtS/ppTradeUsd/toFixed(2); forex keeps cents and real price decimals.
test('money and price formatters: futures unchanged, forex in cents and real decimals', () => {
  const fut = inPage({});
  assert.equal(fut.money(-1.2), '−$1.2');            // old fmt: toLocaleString as it was
  assert.equal(fut.money(1265), '$1,265');
  assert.equal(fut.moneySigned(2.6), '+$2.6');        // old fmtS
  assert.equal(fut.moneySigned(-144), '−$144');
  assert.equal(fut.moneySigned(0), '$0');
  assert.equal(fut.tradeUsd(-46.4), '−$46');          // old ppTradeUsd: whole dollars
  assert.equal(fut.roundMoney(1.27), 1);
  assert.equal(fut.price(28259.5), '28259.50');       // old toFixed(2)
  assert.equal(fut.moveText(-8.5, 28111), '−8.50 pts');

  const fx = inPage({ __ppMarket: { market: 'forex' } });
  assert.equal(fx.money(-1.2), '−$1.20');
  assert.equal(fx.money(2.6), '$2.60');
  assert.equal(fx.money(1265), '$1,265.00');
  assert.equal(fx.moneySigned(2.6), '+$2.60');
  assert.equal(fx.moneySigned(-144.25), '−$144.25');
  assert.equal(fx.tradeUsd(-0.26), '−$0.26');
  assert.equal(fx.tradeUsd(0.99), '+$0.99');
  assert.equal(fx.roundMoney(1.268), 1.27);
  assert.equal(fx.price(1.1009), '1.10090');          // a currency pair: 5 decimals
  assert.equal(fx.price(151.237), '151.237');         // a yen pair: 3
  assert.equal(fx.price(2650.4), '2650.40');          // gold, indices: 2
  assert.equal(fx.price(null), '—');
  assert.equal(fx.moveText(-0.00041, 1.1009), '−4.1 pips');
  assert.equal(fx.moveText(0.25, 151.2), '+25.0 pips');
  assert.equal(fx.moveText(-3.5, 2650), '−3.50 pts');
});

// Live look 2026-11-17: the open-trade card read "Long 0.02 EURUSD#584893555" (the MT5 ticket shown as part of the
// instrument), and the futures month-code strip would cut a CFD name ("GER40" -> "GE").
test('symbol: futures drops the contract month; forex drops the MT5 ticket and keeps the name', () => {
  const fut = inPage({});
  assert.equal(fut.symbol('MNQZ6'), 'MNQ');
  assert.equal(fut.symbol('MGC'), 'MGC');
  const fx = inPage({ __ppMarket: { market: 'forex' } });
  assert.equal(fx.symbol('EURUSD#584893555'), 'EURUSD');
  assert.equal(fx.symbol('XAUUSD'), 'XAUUSD');
  assert.equal(fx.symbol('GER40'), 'GER40');
  assert.equal(fx.symbol('US30'), 'US30');
});
