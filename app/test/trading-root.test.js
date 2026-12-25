'use strict';
// 2026-11-03: orders come from TradingView, which the app can't read, so the app follows the
// order's instrument in NinjaTrader and the trader can set it; both reach the screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');

test('the server stores the trader\'s instrument and applies it before the bridge starts', () => {
  assert.match(SRC, /case 'trading-root-set':/);
  assert.match(SRC, /cfg\.tradingRoot = want; saveConfig\(cfg\);/);
  // F1 (2026-11-16): the start is behind the market profile's tradingView switch; setHome still runs first.
  assert.match(SRC, /const r = \(loadConfig\(\) \|\| \{\}\)\.tradingRoot; if \(r\) mcpBridge\.setHome\(r\);[\s\S]{0,100}await mcpBridge\.start\(\);/);
});

test('a switch names Pattern 6 from today\'s saved trades and says it followed the order', () => {
  const fn = SRC.slice(SRC.indexOf('function onChartInstrumentChanged'), SRC.indexOf('function runMechanicalCheckQuietly'));
  assert.match(fn, /day_trades__/);
  assert.match(fn, /Pattern 6: one instrument per day/);
  assert.match(fn, /followed: follow \? follow\.why : null/);
  assert.match(fs.readFileSync(path.join(UI, 'live-ws.js'), 'utf8'), /Now reading ' \+ m\.root \+ ', following your '/);
});

test('the top bar and the morning recap both set the instrument', () => {
  assert.match(fs.readFileSync(path.join(UI, 'Workspace live.html'), 'utf8'), /window\.PPLiveAct\.setTradingRoot\(s\)/);
  assert.match(fs.readFileSync(path.join(UI, 'v3-morning.jsx'), 'utf8'), /setTradingRoot\(x\)/);
});

test('an instrument change drops the cached day, week and month levels, so MGC never gets MNQ levels', () => {
  const fn = SRC.slice(SRC.indexOf('function onChartInstrumentChanged'), SRC.indexOf('function runMechanicalCheckQuietly'));
  for (const c of ['pdhPdlCache', 'pwhPwlCache', 'cwhCwlCache', 'cmhCmlCache', 'trendCache']) {
    assert.match(fn, new RegExp(c + ' = \{ value: null, at: 0 \}'), c + ' is cleared');
  }
});
