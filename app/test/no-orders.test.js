'use strict';
// 2026-11-20, Anoop: "remove everything related to placing order." The app places, closes and cancels no
// orders, anywhere. The removed code is kept in tradingview-orders/ at the repo root. These pin the removal so
// a later change cannot quietly bring an order path back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(APP, p), 'utf8');
const policy = require('../mcp-tool-policy');

test('every order tool is recognised and refused; reads are not', () => {
  for (const t of ['trading_place_market_order', 'trading_cancel_order', 'trading_close_position', 'trading_modify_order', 'trading_flatten'])
    assert.equal(policy.isOrderTool(t), true, t);
  for (const t of ['trading_get_positions', 'trading_get_account', 'trading_get_orders', 'quote_get', 'chart_get_state'])
    assert.equal(policy.isOrderTool(t), false, t);
  assert.equal(policy.isExternallyRefused('trading_close_position'), true);
});

test('the server refuses order tools at the bridge itself, not only at the external routes', () => {
  const s = read('server.js');
  assert.match(s, /mcpBridge\.callTool = \(name, args\) => \(require\('\.\/mcp-tool-policy'\)\.isOrderTool\(name\)/);
});

test('no live code calls an order tool or the removed order functions', () => {
  const code = (f) => read(f).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  const s = code('server.js');
  assert.doesNotMatch(s, /callTool\('trading_(place|cancel|close)/);
  for (const name of ['placeMarketOrder(', 'handleTradeConfirm(', 'handlePanelOrderRequest(', "case 'trade-confirm-request'", "case 'panel-order-request'", "case 'order-cancel'", "case 'autonomy-set'"])
    assert.ok(!s.includes(name), name);
  assert.doesNotMatch(s, /TV_ALLOW_LIVE_ORDERS === '1'/);
});

test('the NinjaTrader adapter has no order, close or cancel route', () => {
  const a = read('nt8-tool-adapter.js');
  for (const r of ["'/order?", "'/close?", "'/cancel?", 'trading_place_market_order:', 'trading_cancel_order:']) assert.ok(!a.includes(r), r);
});

test('Telegram has no /close, /yes or order-from-a-message', () => {
  const t = read('telegram-bot.js');
  for (const r of ["case '/close'", "case '/yes'", '_parseTrade(', 'tgPlaceOrder', 'tgFlatten']) assert.ok(!t.includes(r), r);
});

test('the guards warn and never act', () => {
  const s = read('server.js');
  assert.ok((s.match(/const canAct = false;/g) || []).length >= 4, 'per-trade stop and protection, in the guard and in its status');
  assert.match(s, /canAct: false, \/\/ 2026-11-20: the app places no orders; the size guard warns/);
});

test('ASSIST can never be on: the autonomy module always reads it as switched off', () => {
  assert.match(read('server.js'), /getActiveRules: \(\) => Object\.assign\(\{\}, getActiveRules\(\), \{ autonomyEnabled: false \}\)/);
});

test('no screen offers a ticket, a Confirm or the You / Partner switch', () => {
  const ui = path.join('renderer', 'design', 'ui_kits', 'payoutpartner');
  const all = fs.readdirSync(path.join(APP, ui)).filter((f) => /\.(jsx|js|html)$/.test(f) && !/bundle/.test(f))
    .map((f) => read(path.join(ui, f))).join('\n');
  for (const r of ['confirmTicket', 'offerTicket', 'setAutonomy', 'trade-ticket-suggested', 'trade-confirm-request', 'panel-order-request', "options={['YOU','PARTNER']}"])
    assert.ok(!all.includes(r), r);
  const classic = read('renderer/ws-client.js') + read('renderer/index.html');
  for (const r of ['sendTradeConfirm', 'panelOrderRequest', 'trade-ticket-suggested', 'ctrl-assist-btn', 'poOfferTicket']) assert.ok(!classic.includes(r), r);
});

test('no launcher can switch live orders on', () => {
  const root = path.join(APP, '..');
  for (const f of fs.readdirSync(root).filter((x) => /\.bat$/i.test(x))) {
    const b = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/set "TV_ALLOW_LIVE_ORDERS=1"/.test(b) && !/set "NT8_ORDERS_LIVE=1"/.test(b), f);
  }
  assert.equal(fs.existsSync(path.join(APP, 'launch-live.bat')), false);
});
