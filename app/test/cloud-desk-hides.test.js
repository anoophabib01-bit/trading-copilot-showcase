'use strict';
// 2026-11-13: the cloud desk (Connector users) has no TradingView and can never place an order,
// so the V3 screen must not show order controls or chart-marking actions there. The server says
// `cloud` in /api/pp-state; the renderer keeps it in window.PP_CLOUD and hides by it. Anoop's own
// desktop never sets MNQ_CLOUD_DESK, so nothing changes there. The skin picker is gone for everyone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const R = 'renderer/design/ui_kits/payoutpartner/';

test('the server tells the screen it is the cloud desk', () => {
  assert.ok(read('pp-state.js').includes('cloud: !!ext.cloud'));
  assert.ok(read('server.js').includes('cloud: CLOUD_DESK, redFolder, rules: getActiveRules(), mode: currentMode'));
  assert.ok(read(R + 'live-data.js').includes('window.PP_CLOUD = !!s.cloud;'));
  assert.ok(read(R + 'live-ws.js').includes('window.PP_CLOUD = !!s.cloud;'));
});

test('TradingView chart actions are hidden on the cloud desk', () => {
  const left = read(R + 'v2-left.jsx');
  assert.ok(left.includes("{(window.PP_EXIT_SERVER||window.ppFeedName()!=='TradingView')"), 'NinjaTrader shows Copy exit price, not Mark exit on chart');
  assert.ok(left.includes("{window.ppFeedName()==='TradingView'&&<button onClick={onNewsChart}"), 'NinjaTrader cannot draw, so no Mark on chart');
  assert.ok(read(R + 'Workspace live.html').includes("replies:window.PP_CLOUD?['Run checklist','Log a trade']:"), 'pull live reading chip');
});

test('TradingView recovery becomes a NinjaTrader check in NinjaTrader mode', () => {
  const p = read(R + 'v3-parity.jsx');
  assert.ok(p.includes('window.PPLiveAct.fixCheck()') && p.includes('Check {window.ppFeedName()} now'), 'Connection recovery asks NinjaTrader');
  assert.ok(read(R + 'v2-shell.jsx').includes("'Check my '+window.ppFeedName()+' connection again'"), 'Guards menu names NinjaTrader');
  for (const f of ['v2-tabs.jsx', 'v3-chat.jsx', 'v3-strip.jsx', 'v3-accounts.jsx', 'Workspace live.html']) assert.ok(read(R + f).includes('window.ppFeedName()'), f + ' names the platform the desk reads');
});

test('no skin picker and no Classic link', () => {
  assert.ok(!read(R + 'v2-shell.jsx').includes('<F label="Skin"'));
  assert.ok(!read(R + 'v2-shell.jsx').includes("label:'Classic'"));
  assert.ok(!read(R + 'Workspace live.html').includes('<TweakSelect label="Design"'));
});
