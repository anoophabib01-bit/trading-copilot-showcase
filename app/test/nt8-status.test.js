'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tfToPeriod, toAppBars } = require('../nt8-bars.js');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const server = read('server.js');
const ui = (f) => read('renderer', 'design', 'ui_kits', 'payoutpartner', f);
const bridge = read('..', 'NT8_BRIDGE', 'ninjascript', 'NTBridge.cs');

test('weekly and monthly codes map to their periods', () => {
  assert.deepEqual(tfToPeriod('W'), { period: 'week', value: 1 });
  assert.deepEqual(tfToPeriod('M'), { period: 'month', value: 1 });
});

test('weekly and monthly bars keep their close date, at 00:00 UTC', () => {
  const close = Date.UTC(2026, 9, 30, 21) / 1000;
  assert.equal(toAppBars([{ close_utc: close, open: 1, high: 2, low: 0, close: 1 }], 'W')[0].time, Date.UTC(2026, 9, 30) / 1000);
  assert.equal(toAppBars([{ close_utc: close, open: 1, high: 2, low: 0, close: 1 }], 'M')[0].time, Date.UTC(2026, 9, 30) / 1000);
});

test('the bridge accepts week and month', () => {
  assert.ok(bridge.includes('BarsPeriodType.Week'));
  assert.ok(bridge.includes('BarsPeriodType.Month'));
  assert.ok(bridge.includes('period must be minute, day, week or month'));
});

test('the server sends NT8 status with the app state', () => {
  const at = server.indexOf("url === '/api/pp-state'");
  assert.ok(server.slice(at, at + 800).includes('nt8Bridge ? nt8Bridge.status() : { enabled: false }'));
});

test('pp-state carries the NT8 status', () => {
  assert.ok(read('pp-state.js').includes('nt8: ext.nt8 || { enabled: false }'));
});

// 2026-11-25: the Feed button is folded into Guards; its checks are the second half of the Guards menu.
test('the Guards menu shows NinjaTrader only when the comparison is on', () => {
  const shell = ui('v2-shell.jsx');
  assert.ok(shell.includes("{head:window.ppFeedName()}"));
  assert.ok(shell.includes('PP.nt8&&PP.nt8.enabled'));
});

test('the page copies the NT8 status from the app state', () => {
  // 2026-11-21: copied only from a payload that carries it (a partial refresh must not flip it to "not NinjaTrader")
  assert.ok(ui('live-data.js').includes('if (s.nt8) {\n      PP.nt8 = s.nt8;') || ui('live-data.js').replace(/\r\n/g, '\n').includes('if (s.nt8) {\n      PP.nt8 = s.nt8;'));
  assert.ok(!ui('live-data.js').includes('PP.nt8 = s.nt8 || { enabled: false };'));
});

test('the page refreshes the NT8 status on its own', () => {
  const ws = ui('live-ws.js');
  assert.ok(ws.includes('NT8_STATUS_MS'));
  assert.ok(ws.includes('PP.nt8 = s.nt8'));
});

test('the level logger records which chart it read and skips anything but MNQ', () => {
  const log = fs.readFileSync(path.join(__dirname, '..', '..', 'NT8_BRIDGE', 'scripts', 'levels-log.mjs'), 'utf8');
  assert.ok(log.includes('row.chart ='));
  assert.ok(log.includes('row.skipped ='));
});

test('the bridge writes only on the order routes, and orders start off', () => {
  assert.ok(bridge.includes('public bool OrdersEnabled = false;'));
  assert.ok(bridge.includes('"/order"') && bridge.includes('"/cancel"') && bridge.includes('"/flatten"'));
  assert.ok(bridge.includes('bool writeRoute ='));
  assert.ok(bridge.includes('j.Key("read_only").V(!cfg.OrdersEnabled);'));
});

test('every order is logged before it is sent', () => {
  const at = bridge.indexOf('public string Place(');
  const body = bridge.slice(at, at + 2500);
  assert.ok(body.indexOf('Audit(') < body.indexOf('.Submit('));
});

test('NT8_MODE swaps the bridge at one point, and the default stays TradingView', () => {
  assert.ok(server.includes("const NT8_MODE = process.env.NT8_MODE === '1';"));
  assert.ok(server.includes("? require('./nt8-tool-adapter').createNt8BridgeFromConfig("));
  assert.ok(server.includes(": require('./mcp-bridge');"));
});

test('NinjaTrader mode shows its status and price alerts reach the app', () => {
  const at = server.indexOf("url === '/api/pp-state'");
  assert.ok(server.slice(at, at + 800).includes("mode: 'nt8'"));
  assert.ok(server.includes("global.__nt8Alert = (a) => broadcast({ type: 'session-alert'"));
});

test('the TradingView menu is hidden in NinjaTrader mode', () => {
  assert.ok(ui('v2-shell.jsx').includes("PP.nt8.mode==='nt8'"));
});

// 2026-11-08: the screenshot said "TRADINGVIEW DISCONNECTED" while the server was down, because the
// name came only from /api/pp-state. The banner must name NinjaTrader unless TradingView is known.
test('the not-connected banner names NinjaTrader unless the server said TradingView', () => {
  // 2026-11-24: the banner became the one alert line (alert-priority.js), which names c.platform; the page fills it
  // from window.ppFeedName(), and the shell's fallback uses it too.
  const shell = ui('v2-shell.jsx');
  assert.ok(shell.includes('PPAlertPriority.pickAlert(c)') && shell.includes('platform:window.ppFeedName'));
  assert.ok(ui('Workspace live.html').includes('platform:window.ppFeedName()'));
  const ap = ui('alert-priority.js');
  assert.ok(ap.includes("'Waiting for ' + p + ' to connect.") && !/TradingView|TRADINGVIEW/.test(ap), 'no hardcoded TradingView in the alert words');
  assert.ok(!shell.includes("'TRADINGVIEW'"), 'no hardcoded TradingView fallback in the banner');
  const data = ui('live-data.js');
  assert.ok(data.includes("mode === 'tv' ? 'TradingView' : window.SizeWords.platformName()"), 'unknown mode defaults to NinjaTrader');
  assert.ok(data.includes("localStorage.setItem('pp.feedMode'"), 'last known mode survives a server outage');
});

test('START PAYOUTPARTNER.bat defaults to NinjaTrader; only PP_FEED=tv wrappers reach TradingView', () => {
  const root = path.join(__dirname, '..', '..');
  const main = fs.readFileSync(path.join(root, 'START PAYOUTPARTNER.bat'), 'utf8');
  const handoff = main.indexOf('call "%~dp0START NINJATRADER MODE.bat"');
  assert.ok(handoff !== -1 && handoff < main.indexOf('ensure-tradingview'), 'hand-off comes before anything opens TradingView');
  for (const f of ['START PAYOUTPARTNER (TRADINGVIEW BACKUP).bat', 'START PARITY BRANCH.bat', 'BACKUP - OLD UI (7433).bat']) {
    assert.ok(fs.readFileSync(path.join(root, f), 'utf8').includes('set "PP_FEED=tv"'), f + ' must keep running TradingView');
  }
});

test('the launcher sets NT8_MODE and never starts TradingView', () => {
  const bat = fs.readFileSync(path.join(__dirname, '..', '..', 'START NINJATRADER MODE.bat'), 'utf8');
  assert.ok(bat.includes('set "NT8_MODE=1"'));
  assert.ok(!bat.includes('ensure-tradingview'));
  assert.ok(!bat.includes('NT8_ORDERS_LIVE=1"'));
});

test('a relaunch keeps NinjaTrader mode', () => {
  assert.ok(server.includes("'nt8-mode.flag'"));
  for (const f of ['launch.bat']) {
    assert.ok(read(f).includes('logs\\nt8-mode.flag'), f);
  }
});

test('exits go in only after the entry fills, and leftovers are cleaned up', () => {
  const place = bridge.slice(bridge.indexOf('public string Place('), bridge.indexOf('public string Cancel('));
  assert.ok(!place.includes('OrderType.StopMarket'));
  assert.ok(bridge.includes('private void OnOrder('));
  assert.ok(bridge.includes('private void OnPosition('));
  assert.ok(bridge.includes('Code = "ORPHAN"'));
  assert.ok(bridge.includes('"/close"'));
});

test('an unwritable audit log stops the order', () => {
  assert.ok(bridge.includes('if (!Audit("sending"'));
});

test('refusals are not remembered, so turning orders on works', () => {
  assert.ok(bridge.includes('if (refusal == null) ledger.Remember('));
});

test('the slot lookup used by the order risk check exists', () => {
  assert.ok(server.includes('activeSlotId()'));
  assert.match(server, /function activeSlotId\(\)/);
});

test('the floor lookup is reachable from the order path', () => {
  assert.match(server, /^function accountFloorOverride\(\)[\s\S]*^const httpServer = /m);
});
