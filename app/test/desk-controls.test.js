'use strict';
// 2026-11-05 V3 By Question frame: the logo returns to the chat, the tour walks the 5 tabs,
// Search (Ctrl+K) opens blocks, rules and trades, and the clock shows any of 5 time zones.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('../renderer/design/vendor/babel.min.js');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');

function load(PP) {
  const ctx = { React: { createElement: () => null }, PP, PP_TAB_MAP: { money: { label: 'Money' }, process: { label: 'Process' }, market: { label: 'Market' }, setup: { label: 'Setup' }, accounts: { label: 'Accounts' } }, localStorage: { getItem: () => null, setItem: () => {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(babel.transform(read('v3-desk-controls.jsx'), { presets: ['react'] }).code, ctx);
  return ctx;
}

test('clicking the logo returns to the chat', () => {
  assert.match(read('v2-shell.jsx'), /<button onClick=\{\(\)=>setTab\('chat'\)\} title="Back to chat" aria-label="PayoutPartner, back to chat"/);
});

test('the guided tour walks the five tabs and never opens an old tab name', () => {
  const t = read('v2-tour.jsx');
  const tabs = [...t.matchAll(/tab:'([a-z]+)'/g)].map((m) => m[1]);
  assert.ok(tabs.length >= 8 && tabs.length <= 9, 'the tour is 8 or 9 steps (Anoop, 2026-11-12)');
  for (const x of tabs) assert.ok(['money', 'process', 'market', 'setup', 'accounts', 'chat'].includes(x), 'old tab in the tour: ' + x);
  for (const x of ['money', 'process', 'market', 'setup', 'accounts']) assert.ok(tabs.includes(x), 'tour visits ' + x);
  assert.doesNotMatch(t, /Six places|Overview shows/);
});

test('search finds a block by its title and opens its tab', () => {
  const w = load({ rules: [['Size cap', '4 per entry']], journalTrades: [] });
  const r = w.ppSearch('forens');
  assert.equal(r[0].kind, 'Block');
  assert.equal(r[0].label, 'Forensics');
  assert.equal(r[0].tab, 'process');
  assert.equal(w.ppSearch('race')[0].tab, 'money');
});

test('search finds rules and trades, and waits for two letters', () => {
  const w = load({ rules: [['Size cap', '4 per entry']], journalTrades: [{ date: '4/11/2026', time: '16:01', side: 'Long', qty: 3, sym: 'MNQ', pnl: -1091, mistake: 'revenge, oversize', pb: 'A' }] });
  assert.equal(w.ppSearch('s').length, 0);
  assert.ok(w.ppSearch('size cap').some((x) => x.kind === 'Rule' && x.tab === 'process'));
  const t = w.ppSearch('revenge').find((x) => x.kind === 'Trade');
  assert.equal(t.label, '4/11/2026 16:01 · Long 3 MNQ · −$1091');
  assert.equal(t.tab, 'money');
});

test('the clock offers IST, ET, CT, London and UTC and keeps the choice in pp-v3-prefs', () => {
  const w = load({});
  assert.deepEqual([...w.PP_TZS.map((z) => z[1])], ['Asia/Kolkata', 'America/New_York', 'America/Chicago', 'Europe/London', 'UTC']);
  const src = read('v3-desk-controls.jsx');
  assert.match(src, /localStorage\.setItem\('pp-v3-prefs'/);
  assert.match(src, /Session windows and trade times inside the app stay in IST\./);
});

// 2026-11-19 (Anoop): the guided tour moved INTO the three dots and Settings became an always-visible button.
// This replaces the older rule that there was no gear beside More — his instruction, not a drift.
test('the top bar has Search, the clock menu, the tour inside ⋯ More, and one always-visible Settings', () => {
  const s = read('v2-shell.jsx');
  assert.match(s, /\{wide&&window\.PPSearch&&<PPSearch setTab=\{setTab\}\/>\}/);
  assert.match(s, /window\.PPClockMenu\?<PPClockMenu\/>:/);
  assert.match(s, /<VMenu label="⋯ More" items=\{\[\{icon:'⛶'/);
  const bar = s.slice(s.indexOf('function V2TopBar('), s.indexOf('function V2Alarms('));
  assert.doesNotMatch(bar, />\? Tour<\/button>/, 'the tour is in the three dots, not its own button');
  assert.match(bar, /data-tour="tour-btn"><VMenu label="⋯ More"/, 'the tour step points at the three dots');
  assert.equal((bar.match(/aria-label="Settings"/g) || []).length, 1, 'one Settings button, defined once');
  assert.equal((bar.match(/label:'Settings'/g) || []).length, 0, 'the button replaces the menu entries');
  // It must render at EVERY width: once in the wide arm, once in the narrow one. A narrow desk with Settings
  // only in the menu would leave no way to reach it, which is what Anoop asked to end.
  assert.equal((bar.match(/\{settingsBtn\}/g) || []).length, 2, 'Settings shows at both widths');
  // The tab row reads thick at a glance (Anoop 2026-11-19).
  assert.match(bar, /fontWeight:tab===t\.value\?800:600/);
  assert.match(read('v3-desk-controls.jsx'), /placeholder="⌕ Search" title="[^"]*Ctrl\+K"[\s\S]{0,120}width:104/, 'the search box is small, with Ctrl+K in the tooltip');
  assert.match(read('Workspace live.html'), /src="v3-desk-controls\.jsx"/);
  assert.doesNotMatch(read('v3-desk-controls.jsx'), /#[0-9a-fA-F]{3,6}\b/, 'tokens only');
});
