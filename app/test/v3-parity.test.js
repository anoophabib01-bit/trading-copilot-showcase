'use strict';
// Screens moved from Classic into V3. These guard the promises that matter: the new
// screens never place an order, and V3 chat reaches the same archive as Classic.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = f => fs.readFileSync(path.join(KIT, f), 'utf8');
const firmPacks = require('../firm-packs');

test('the parity screens load before the tabs need them', () => {
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('v3-parity.jsx') > 0 && html.indexOf('v3-parity.jsx') < html.indexOf('v3-chat.jsx'));
});

test('V3 chat is written to the chat archive, both question and reply', () => {
  const src = read('live-ws.js');
  assert.match(src, /archiveChat\('user', lastAsk\.content\)/);
  assert.match(src, /archiveChat\('assistant', text\)/);
  assert.match(src, /type: 'chat-archive-append'/);
});

test('a reload asks for trade and kill state straight away', () => {
  const src = read('live-ws.js');
  assert.match(src, /type: 'in-trade-get'/);
  assert.match(src, /type: 'tv-kill-status-get'/);
});

test('V3 no longer sends you to Classic for what it now has', () => {
  const tabs = read('v2-tabs.jsx');
  for (const gone of ['"week"', '"forensics"', '"ladder"', '"rules"', '"cost"', '"brief"', '"analysis"']) {
    assert.ok(!new RegExp('ppClassicBar\\(\\[[^\\n]*' + gone).test(tabs), gone + ' still links to Classic');
  }
  assert.ok(!tabs.includes('Use Classic → Ladder and Roadmap'));
  assert.ok(!tabs.includes('ppClassicBar'), 'Insights was the last Classic link in a tab');
});

test('both LucidFlex packs are verified and differ only by the consistency add-on', () => {
  const a = firmPacks.loadPack('lucidflex-50k-eod-eval');
  const b = firmPacks.loadPack('lucidflex-50k-eod-eval-c50');
  assert.strictEqual(a.verified, true);
  assert.strictEqual(b.verified, true);
  assert.strictEqual(a.consistency.pct, 40);
  assert.strictEqual(b.consistency.pct, 50);
  assert.strictEqual(a.drawdown.amount, 2000);
  assert.strictEqual(a.drawdown.locksAtBalance, 50100);
});

test('the LucidFlex 25K size matches its verified pack everywhere it is defined', () => {
  const p = firmPacks.loadPack('lucidflex-25k-eod-eval');
  assert.strictEqual(p.verified, true);
  assert.strictEqual(p.profitTarget, 1250);
  assert.strictEqual(p.drawdown.amount, 1000);
  assert.strictEqual(p.drawdown.locksAtBalance, 25100);
  assert.strictEqual(p.consistency.pct, 40);
  const state = fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8');
  assert.match(state, /'25K':\s+\{ eval: \{ start: 25000,\s+target: 1250, buffer: 1000/);
  assert.match(read('v3-parity.jsx'), /'25K':1000/);
});

test('V3 settings offer warnings only, and the funded stop is user-set', () => {
  const shell = read('v2-shell.jsx');
  assert.ok(!shell.includes("label:'Block'"));
  assert.ok(!shell.includes('The app flattens'));
  const src = read('v3-parity.jsx');
  assert.ok(!src.includes('Funded HARD STOP: \u2212$500'));
  assert.match(src, /function PPHardStop/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), /_f >= 50 && _f <= 5000/);
});

test('the picker reads a dropdown choice before the redraw can reset it', () => {
  const src = read('AccountPicker.jsx');
  assert.ok(!/run\(id,\(\)=>A\.acctUpdate\(id,\{(size|stage):e\.target/.test(src));
  assert.match(src, /const to=e\.target\.value;resize\(r,to\);/);
  assert.match(src, /const stage=e\.target\.value\.toLowerCase\(\);run\(/);
});

test('resizing the active account also moves the current account size', () => {
  assert.match(read('live-ws.js'), /patch\.size && slotId === st\.activeSlotId\) fire\(\{ type: 'config-set', key: 'accountSize'/);
});

test('the day cap comes from the active pack, never a fixed number', () => {
  const { dayCapFor } = require('../pp-state');
  const lucid25 = firmPacks.loadPack('lucidflex-25k-eod-eval');
  assert.strictEqual(dayCapFor(lucid25, 25000), 500);
  assert.strictEqual(dayCapFor(firmPacks.loadPack('lucidflex-50k-eod-eval'), 50000), 1200);
  assert.strictEqual(dayCapFor(firmPacks.loadPack('lucidflex-50k-eod-eval-c50'), 50000), 1500);
  assert.strictEqual(dayCapFor(lucid25, 50000), null, 'a pack for another size gives no cap');
  assert.strictEqual(dayCapFor(firmPacks.loadPack('apex-50k-eod-eval'), 50000), null, 'no consistency rule, no cap');
  assert.strictEqual(dayCapFor(null, 25000), null);
  assert.ok(!fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8').includes('dayCap: 1111'));
});

test('Forensics sends every trade, so its counts match the coverage line', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8'), /rows: journalTrades\.map\(/);
});

test('each account can name its broker account from the picker', () => {
  assert.match(read('AccountPicker.jsx'), /A\.acctUpdate\(id,\{brokerAccount:v\|\|null\}\)/);
});

test('the left panel warns past the day cap and V3 no longer sends Week edits to Classic', () => {
  const left = read('v2-left.jsx');
  assert.match(left, /overCap=capped&&today&&today\.pnl>terms\.dayCap/);
  assert.match(left, /Over the best-day limit/); // 2026-11-24 plain words: the day cap is the firm's best-day limit
  assert.ok(!read('v2-tabs.jsx').includes('use Classic → Week'));
});

test('lessons and watches are in V3, with the same store and arming limits', () => {
  const src = read('v3-parity.jsx');
  assert.match(src, /function PPLessons/);
  assert.match(src, /key:'mind_log'/);
  assert.match(src, /AD\.armed\(d\)\.length>=AD\.MAX_ARMED/);
  assert.match(src, /AD\.validate\(/);
  assert.ok(read('Workspace live.html').includes('/armed-detectors.js'));
  assert.ok(!read('v2-tabs.jsx').includes('["Alignment","align"]'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8'), /m\.promoted \? 'Armed' : 'Lesson'/);
});

test('the finished 90-day Roadmap is gone from V3', () => {
  const tabs = read('v2-tabs.jsx');
  assert.ok(!tabs.includes('"apprentice"'));
  assert.ok(!tabs.includes('Roadmap · 90-day'));
});

test('the chooser shows what a size change did and resets without browser popups', () => {
  const src = read('AccountPicker.jsx');
  const live = src.slice(src.indexOf('function AccountPickerLive'));
  assert.ok(!/confirm\(|prompt\(/.test(live));
  assert.match(live, /Rules now follow/);
  assert.match(live, /undoSize/);
  assert.match(live, /Reset to /);
  assert.match(live, /same\?'Balance stays '/, 'it must not claim the balance held when it moved');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8'), /const sizeRules = \{\}/);
});

// 2026-11-03: the IN TRADE strip became the Status Rail; its trade, break and loss lines live there.
test('the IN TRADE rail stays up and never invents a loss rule', () => {
  const src = read('rail-state.js');
  assert.match(src, /'No open trade · ' \+ count/);
  assert.match(src, /mmss\(c\.breakLeftSec\) \+ ' left/);
  assert.match(src, /2nd loss today/);
  assert.ok(!src.includes('2 losses = done'));
  assert.match(read('v3-rail.jsx'), /<V2InTradeOpen t=\{t\}/, 'the full trade detail is one click away');
  assert.match(read('Workspace live.html'), /LIVE&&<div data-tour="level-watch"><PPStatusRail t=\{inTrade\}/);
});

test('active firm rules lead the Rules tab and warn on a mismatch', () => {
  const src = read('v3-parity.jsx');
  assert.match(src, /function PPActiveRules/);
  assert.match(src, /RULES MISMATCH/);
  assert.match(src, /UNVERIFIED/);
  // 2026-11-03 desk: today's rule sheet comes first, then the Rulebook, then the firm rules, then the limits.
  const rules = read('v2-tabs.jsx').slice(read('v2-tabs.jsx').indexOf('function Rules2('));
  assert.ok(rules.indexOf('<PPActiveRules notify={notify}/>') > 0 && rules.indexOf('<PPActiveRules notify={notify}/>') < rules.indexOf('<PPRulesEnforced/>'));
  assert.ok(!read('v2-tabs.jsx').includes('<PPFirmPick'));
  assert.match(read('Workspace live.html'), /<PPRulesBanner /);
});

test('the cockpit opens in the main pane and calls the cooldown a reminder', () => {
  const src = read('v3-payout.jsx');
  assert.match(read('Workspace live.html'), /position:'relative'\}\}>\{tab==='chat'\?chatPanel:tabPanel\}\{LIVE&&<PPCockpit /);
  assert.match(src, /a reminder, not a lock/);
  assert.ok(!src.includes('No entry until'));
  assert.match(src, /✕ Back to chat/);
});

test('scorecard replies can be matched to their request', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), /type: 'scorecard-data', reqId: msg\.reqId/);
});
