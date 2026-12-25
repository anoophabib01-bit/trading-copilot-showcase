'use strict';
// Stage 1 (2026-11-29) leftovers: the last places a cloud desk still showed the owner's words or behaviour.
// Each is cloud-only (window.PP_CLOUD on the page, CLOUD_DESK on the server); the owner's text is pinned unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const R = 'renderer/design/ui_kits/payoutpartner/';

test('tour: the cloud Setup step says the desk warns and the trader places every trade; the owner keeps "enforces"', () => {
  const t = read(R + 'v2-tour.jsx');
  assert.ok(t.includes("bc:'The drawdown, daily loss and size limits of your firm, and your Rulebook. Set this once and the desk warns you when a rule is close or broken. You place every trade yourself.'"));
  assert.ok(t.includes('your trading mode and playbook switches. Set this once and the desk enforces it.'), 'owner wording unchanged');
  assert.equal((t.match(/bc:'[^']*enforce/g) || []).length, 0, 'no cloud step says enforce');
});

test('rulebook: every personal section is hidden on a cloud desk, still shown to the owner', () => {
  const p = read(R + 'v3-parity.jsx');
  const m = p.match(/PP_RULEBOOK\.filter\(\(\[title\]\)=>!\(window\.PP_CLOUD&&\/(.+?)\/\.test\(title\)\)\)/);
  assert.ok(m, 'the cloud filter is in place');
  const hidden = new RegExp(m[1]);
  const titles = [...p.matchAll(/^ \['([^']+)',\[/gm)].map((x) => x[1]);
  assert.equal(titles.length, 5);
  for (const t of titles) assert.ok(hidden.test(t), 'hidden on cloud: ' + t);
});

test('morning recap: the overnight playbook setups line is not shown on a cloud desk', () => {
  const s = read(R + 'v3-morning.jsx');
  assert.ok(s.includes("{!window.PP_CLOUD&&<div style={{...v2.k,marginTop:4,lineHeight:1.45}}>{on.setups.length?"));
});

test('rulebook columns: a cloud desk names only Jessi', () => {
  const s = read(R + 'v3-rulebook.jsx');
  assert.ok(s.includes("({rb.cloud?'Jessi':who})"));
  assert.ok(!s.includes("'Jessi, Debate, Scalper agent'"));
});

test('guard toast: no file names on a cloud desk; the owner keeps his', () => {
  const s = read(R + 'Workspace live.html');
  assert.ok(s.includes("notify(window.PP_CLOUD?'ℹ The stop and daily loss guards follow your rules in Setup. They have no on/off switch here; the chip shows their live status.':'ℹ Stop / Protection guards are set from rules.json"));
});

test('scalper mode: a cloud desk always reads Standard and cannot be set to Scalper', () => {
  const s = read('server.js');
  const fn = s.slice(s.indexOf('function loadRules() {'), s.indexOf('function withResolvedSessionWindows('));
  assert.ok(fn.includes("if (CLOUD_DESK) raw.tradingMode = 'standard';"), 'loadRules');
  assert.ok(s.includes("const mode = (msg.mode === 'scalper' && !CLOUD_DESK) ? 'scalper' : 'standard';"), 'trading-mode-set');
});

test('scalper chat: on a cloud desk it is handled as normal chat, never the Scalper persona; the owner keeps his path', () => {
  const s = read('server.js');
  const at = s.indexOf("if (CLOUD_DESK && msg && msg.type === 'scalper-chat-send') msg.type = 'jessi-chat-send';");
  assert.ok(at > 0, 'the message is re-typed on a cloud desk');
  assert.ok(at < s.indexOf('    switch (msg.type) {', at - 1) && s.indexOf('    switch (msg.type) {', at) - at < 200, 'before the dispatch switch');
  assert.match(s, /case 'scalper-chat-send': if \(replySafetyIfNeeded\(ws, msg, 'scalper-done'\)\) break;[^\n]*handleScalperChat\(ws, msg\); break;/);
});

test('cloud chart brief: chart context only, no "coaching", no "his"/"him"', () => {
  const b = require('../cloud-chart-brief');
  assert.doesNotMatch(b.NO_SIGNALS, /coach|\bhis\b|\bhim\b/i);
  assert.match(b.NO_SIGNALS, /give chart context only, never an entry, a stop, a target or a call to buy or sell/);
  assert.doesNotMatch(b.brief({}, null, 'NinjaTrader'), /coach|\bhis\b|\bhim\b/i);
});

test('loop: the degraded raw record does not say "coaching model" on a cloud desk', () => {
  const s = read('server.js');
  assert.ok(s.includes("+ ` Trend: ${rec.trend}.` + (CLOUD_DESK ? '' : ' (The coaching model was unavailable — this is the raw record.)')"));
});
