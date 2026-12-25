'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ov = require('../overnight-view');

// 15-minute bars from 2026-11-02 20:00 UTC to 2026-11-03 13:00 UTC, in NinjaTrader's shape (time in seconds).
const START = Date.UTC(2026, 10, 2, 20, 0) / 1000;
function bars(n, f) { const out = []; for (let i = 0; i < n; i++) { const p = f(i); out.push({ time: START + i * 900, open: p, high: p + 4, low: p - 4, close: p + 1 }); } return out; }

test('the overnight view gives the range, high, low and net move since the last exit', () => {
  const b15 = bars(68, (i) => 20000 + i * 2);
  const v = ov.overnightView({ bars15: b15, bars5: [], fromMs: START * 1000, nowMs: (START + 68 * 900) * 1000 });
  assert.equal(v.available, true);
  assert.equal(v.high.price, 20000 + 67 * 2 + 4);
  assert.equal(v.low.price, 20000 - 4);
  assert.equal(v.move, (20000 + 67 * 2 + 1) - 20000);
  assert.equal(v.range, v.high.price - v.low.price);
  assert.match(v.summary, /up \d+ points/);
});

test('the Asian and London sessions are shown separately', () => {
  const b15 = bars(68, (i) => 20000 + i);
  const v = ov.overnightView({ bars15: b15, bars5: [], fromMs: START * 1000, nowMs: (START + 68 * 900) * 1000 });
  const names = v.sessions.map((s) => s.name);
  assert.deepEqual(names, ['Asia', 'London']);
  assert.ok(v.sessions.every((s) => Number.isFinite(s.high) && Number.isFinite(s.low)));
});

test('only bars after the last exit count', () => {
  const b15 = bars(68, (i) => (i < 10 ? 30000 : 20000));
  const v = ov.overnightView({ bars15: b15, bars5: [], fromMs: (START + 10 * 900) * 1000, nowMs: (START + 68 * 900) * 1000 });
  assert.ok(v.high.price < 30000);
});

test('no bars means it says so, instead of showing a quiet night', () => {
  const v = ov.overnightView({ bars15: [], bars5: [], fromMs: 0, nowMs: 1 });
  assert.equal(v.available, false);
  assert.match(v.reason, /No overnight bars/);
});

test('the window starts at the last exit, or 16 hours back, and never more than 24 hours back', () => {
  const now = Date.UTC(2026, 10, 3, 12, 0);
  assert.equal(ov.windowStart({ '2026-11-02': [{ x: now - 3600000 }] }, '2026-11-02', now), now - 3600000);
  assert.equal(ov.windowStart({}, '2026-11-02', now), now - 16 * 3600000);
  assert.equal(ov.windowStart({ '2026-11-02': [{ x: now - 48 * 3600000 }] }, '2026-11-02', now), now - 24 * 3600000);
});

test('the morning recap carries the overnight view from NinjaTrader bars, and the pop-up shows it', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const c = src.slice(src.indexOf("case 'morning-recap-get':"), src.indexOf("case 'accounts-journey':"));
  assert.match(c, /mcpBridge\.getBars\(root, '15'/);
  assert.match(c, /mcpBridge\.homeRoot\(\)/, 'reads the instrument the trader is on');
  assert.match(c, /overnightView\.windowStart\(dayTrades, recap\.date/);
  const jsx = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-morning.jsx'), 'utf8');
  assert.match(jsx, /Overnight, while you were away/);
  assert.match(jsx, /\{overnight\}/, 'full overnight view behind Show details');
  assert.match(jsx, /Overnight: \{mrMove\(on\)\}/, 'one short overnight line up front');
});

test('Playbook B parts are named, so the same bar never reads as a duplicate', () => {
  const v = ov.labelSetups([{ playbook: 'B', component: 'SFP', direction: 'BEARISH', barTime: 0, close: 1 }, { playbook: 'B', component: 'FVG', direction: 'BEARISH', barTime: 0, close: 1 }]);
  assert.deepEqual(v.map((s) => s.name), ['Playbook B (SFP)', 'Playbook B (FVG)']);
});
