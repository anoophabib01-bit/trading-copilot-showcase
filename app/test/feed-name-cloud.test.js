'use strict';
// 2026-11-21: habib22's FOREX cloud desk showed "⚠ TRADINGVIEW NOT CONNECTED — PRICES AND POSITIONS ARE STALE" while it
// was being rebuilt. The banner (v2-shell.jsx) names window.ppFeedName(); that returned "TradingView" whenever PP.nt8 had
// no mode 'nt8', and the 30 s status poll (live-ws.js) wrote nt8 = { enabled: false } from a 500 {error} reply. A cloud
// desk has no TradingView backup at all: it must always name its own platform (MetaTrader 5 on forex, X31).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ui = (f) => fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', f), 'utf8').replace(/\r\n/g, '\n');
const data = ui('live-data.js');

// The real ppFeedName (and its cloud check), run in a sandbox page.
function feedName({ host, cloud, nt8, stored, market = 'forex' }) {
  const from = data.indexOf('  var cloudDesk = function () {');
  const to = data.indexOf('  };', data.indexOf('  window.ppFeedName = function () {')) + 4;
  assert.ok(from > 0 && to > from, 'ppFeedName found in live-data.js');
  const window = { PP_CLOUD: cloud, PP: { nt8 }, SizeWords: { platformName: () => (market === 'forex' ? 'MetaTrader 5' : 'NinjaTrader') } };
  const sandbox = { window, location: { hostname: host }, localStorage: { getItem: () => stored } };
  vm.runInNewContext(data.slice(from, to), sandbox);
  return window.ppFeedName();
}

test('a cloud forex desk names MetaTrader 5, even after a failed read left "TradingView" behind', () => {
  // the 21 Nov case: the poll wrote { enabled: false }, PP_CLOUD false, on the desk's own address
  assert.equal(feedName({ host: 'deskfx-f73e7e90d328.payoutpartner.co', cloud: false, nt8: { enabled: false } }), 'MetaTrader 5');
  assert.equal(feedName({ host: 'deskfx-f73e7e90d328.payoutpartner.co', cloud: undefined, nt8: undefined, stored: 'tv' }), 'MetaTrader 5', 'a stale stored "tv" too');
  assert.equal(feedName({ host: 'desk-production-eff5.up.railway.app', cloud: false, nt8: { enabled: false }, market: 'futures' }), 'NinjaTrader', 'the main desk on its Railway address');
  assert.equal(feedName({ host: 'desk.payoutpartner.co', cloud: true, nt8: { enabled: false }, market: 'futures' }), 'NinjaTrader');
});

test('the owner\'s desktop app keeps its TradingView backup naming', () => {
  assert.equal(feedName({ host: '127.0.0.1', cloud: false, nt8: { enabled: true, mode: 'tv' }, market: 'futures' }), 'TradingView');
  assert.equal(feedName({ host: 'localhost', cloud: false, nt8: { enabled: true, mode: 'nt8' }, market: 'futures' }), 'NinjaTrader');
  assert.equal(feedName({ host: 'localhost', cloud: false, nt8: undefined, stored: null, market: 'futures' }), 'NinjaTrader', 'unknown stays NinjaTrader');
  assert.equal(feedName({ host: 'localhost', cloud: false, nt8: undefined, stored: 'tv', market: 'futures' }), 'TradingView', 'the last known desktop mode survives an outage');
});

test('the 30 s status poll ignores a failed reply instead of writing "not NinjaTrader"', () => {
  const ws = ui('live-ws.js');
  const at = ws.indexOf("fetch('/api/pp-state', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })");
  assert.ok(at > 0, 'non-ok replies are dropped');
  const body = ws.slice(at, at + 400);
  assert.match(body, /if \(!s \|\| !s\.nt8\) return;\n\s*window\.PP\.nt8 = s\.nt8; window\.PP_CLOUD = !!s\.cloud;/);
  assert.ok(!/window\.PP\.nt8 = s\.nt8 \|\| \{ enabled: false \}/.test(ws), 'no fallback that reads as TradingView');
});

// A (61's review): the full-state refresh (PPApplyState) must not flip the status from a payload without nt8 either.
test('PPApplyState copies nt8 (and the remembered mode) only from a payload that carries it', () => {
  const from = data.indexOf('    if (s.nt8) {');
  const to = data.indexOf('else if (!PP.nt8) PP.nt8 = { enabled: false };', from) + 'else if (!PP.nt8) PP.nt8 = { enabled: false };'.length;
  assert.ok(from > 0 && to > from, 'guard found in live-data.js');
  const run = (PP, s) => { const stored = []; vm.runInNewContext(data.slice(from, to), { PP, s, localStorage: { setItem: (k, v) => stored.push([k, v]) } }); return stored; };
  let PP = { nt8: { enabled: true, mode: 'nt8' } };
  assert.deepEqual(run(PP, { accounts: [] }), [], 'a partial refresh stores nothing');
  assert.deepEqual(PP.nt8, { enabled: true, mode: 'nt8' }, 'and keeps the known status');
  assert.deepEqual(run(PP, { nt8: { enabled: true, mode: 'tv' } }), [['pp.feedMode', 'tv']], 'a real TradingView status still counts (desktop backup)');
  PP = {};
  run(PP, {});
  assert.equal(JSON.stringify(PP.nt8), '{"enabled":false}', 'nothing known yet: the old default (made inside the sandbox)');
});
