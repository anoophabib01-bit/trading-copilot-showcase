'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const SRC = read('v3-daily.jsx');
const React = { createElement: (t, p, ...c) => ({ t, p, c: c.flat(Infinity) }) };
const body = SRC.slice(SRC.indexOf('function ppInline'), SRC.indexOf('function ppSign'));
const ppMd = new Function('React', body + '\nreturn ppMd;')(React);
const text = (n) => (n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(text).join('') : text(n.c));


const logic = require('../renderer/checklist-logic');
const ck = SRC.slice(SRC.indexOf('const PP_CK_ITEMS'), SRC.indexOf('function CkTicks'));
const C = new Function(ck + '\nreturn { PP_CK_ITEMS, ppCkReadiness, ppCkStreak, ppCkScreenTrend, ppSessReminder };')();
const allTicks = (secs) => { const t = {}; secs.forEach((s) => C.PP_CK_ITEMS[s].forEach(([id]) => { t[s + '.' + id] = true; })); return t; };

test('bold, bullets and numbers become elements', () => {
  const out = ppMd('**Bias** long\n- one\n- two\n1. first');
  assert.ok(out[0].c.some((x) => x && x.t === 'b'));
  assert.strictEqual(out[1].t, 'ul');
  assert.strictEqual(out[2].t, 'ol');
});

test('a table becomes a table', () => {
  const out = ppMd('| TF | Bias |\n|---|---|\n| 4H | Long |');
  assert.strictEqual(out[0].t, 'table');
  assert.match(text(out[0]), /4H/);
});

test('model text can never become markup', () => {
  const out = ppMd('<img src=x onerror=alert(1)>');
  assert.strictEqual(typeof out[0].c[0], 'string');
  assert.ok(!SRC.includes('dangerouslySetInnerHTML'));
});

test('every panel is on the live Today tab', () => {
  const tabs = read('v2-tabs.jsx');
  for (const c of ['PPMarketBrief', 'PPWatchers', 'PPPerformance', 'PPTradingMode', 'PPLogTrade', 'PPCoachNote', 'PPArmedSetup', 'PPRouter']) assert.ok(tabs.includes('<' + c), c);
});

test('the daily file loads before the chat that uses it', () => {
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('v3-daily.jsx') > 0 && html.indexOf('v3-daily.jsx') < html.indexOf('v3-chat.jsx'));
});

test('a hand-logged trade states it does not touch the ledger', () => { assert.match(SRC, /does not change your ledger/); });

test('raising the size cap needs confirmation', () => { assert.match(read('live-ws.js'), /if \(cap > cur\) \{[\s\S]{0,900}window\.confirm/); });

test('the checklist has the same item counts as Classic', () => {
  const n = (s) => C.PP_CK_ITEMS[s].length;
  assert.deepStrictEqual([n('htf'), n('liq'), n('entry'), n('risk')], [3, 4, 3, 4]);
});

test('a fully ticked playbook A scores GO with the Classic rule', () => {
  const r = C.ppCkReadiness({ pb: 'A · 15M engulf', ticks: allTicks(['htf', 'entry', 'risk']), fw: [1, 1, 1, 1, 1] }, logic);
  assert.strictEqual(r.tier, 'GO');
  assert.strictEqual(r.score, 10);
});

test('an unfinished risk gate is NO-GO however high the score', () => {
  const t = allTicks(['htf', 'entry', 'risk']); delete t['risk.news'];
  assert.strictEqual(C.ppCkReadiness({ pb: 'A · 15M engulf', ticks: t, fw: [1, 1, 1, 1, 1] }, logic).tier, 'NO-GO');
});

test('playbook B counts the liquidity items', () => {
  assert.strictEqual(C.ppCkReadiness({ pb: 'B · London sweep', ticks: allTicks(['htf', 'liq', 'risk']), fw: [1, 1, 1, 1, 1] }, logic).score, 10);
});

// 2026-11-20 Anoop: news is shown, never judged; taking or skipping a trade around it is the trader's choice.
test('a news window does not change the checklist verdict', () => {
  const b = { pb: 'A · 15M engulf', ticks: allTicks(['htf', 'entry', 'risk']), fw: [1, 1, 1, 1, 1] };
  assert.strictEqual(C.ppCkReadiness(b, logic, true).tier, C.ppCkReadiness(b, logic, false).tier);
  assert.notStrictEqual(C.ppCkReadiness(b, logic, true).tier, 'NO-GO');
});

test('playbook C gets no borrowed score', () => {
  assert.strictEqual(C.ppCkReadiness({ pb: 'C · ADX breakout' }, logic).tier, null);
});

test('the streak counts weekdays and a skip breaks it', () => {
  const hist = { '2026-10-29': { doneAt: 'x' }, '2026-10-30': { doneAt: 'x' }, '2026-11-02': { doneAt: 'x' } };
  assert.strictEqual(C.ppCkStreak(hist, '2026-11-02', logic), 3);
  hist['2026-10-30'] = { skipped: true };
  assert.strictEqual(C.ppCkStreak(hist, '2026-11-02', logic), 1);
});

test('screen hours keep the latest entry of each week', () => {
  const hist = { '2026-10-26': { b: { screen: '4' } }, '2026-10-30': { b: { screen: '6' } }, '2026-11-03': { b: { screen: '2' } } };
  assert.deepStrictEqual(C.ppCkScreenTrend(hist, logic).map((r) => r[1]), [6, 2]);
});

test('a failed save shows a banner and reset exists', () => {
  const tabs = read('v2-tabs.jsx');
  assert.match(tabs, /NOT SAVING/);
  assert.match(tabs, /const reset=/);
});

const { contractRoot } = require('../instruments');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('every MNQ chart symbol reads as MNQ, including the delayed feed', () => {
  for (const s of ['CME_MINI_DL:MNQ1!', 'CME_MINI:MNQ1!', 'MNQ1!', 'MNQZ6']) assert.strictEqual(contractRoot(s), 'MNQ', s);
  assert.notStrictEqual(contractRoot('COMEX_MINI_DL:MGC1!'), 'MNQ');
});

test('no monitor still uses the prefix pattern that missed the delayed feed', () => {
  assert.ok(!SERVER.includes('/^(CME_MINI:)?MNQ/'));
});

test('the analysis panels are on the live Today tab', () => {
  const tabs = read('v2-tabs.jsx');
  for (const c of ['PPSideBand', 'PPFrameworkNow', 'PPSignals']) assert.ok(tabs.includes('<' + c), c);
});

test('a stale HTF read says so on screen', () => { assert.match(read('v3-real.jsx'), /old read, do not trade from it/); });

// 2026-11-03: the checklist banner became the Status Rail's CHECK state, still above every tab.
test('the checklist warning sits above every tab and has a working button', () => {
  assert.match(read('Workspace live.html'), /<PPStatusRail t=\{inTrade\} today=\{today\} onTab=\{setTab\} line=\{!topAlert\}\/>/);
  assert.match(read('v3-rail.jsx'), /r\.action==='checklist'\?\['Open the checklist',\(\)=>onTab\('checklist'\)\]/);
  assert.ok(!read('v2-tabs.jsx').includes('<PPStatusRail'));
});

test('no screen component is defined twice', () => {
  const seen = {};
  for (const f of fs.readdirSync(KIT).filter((x) => /^v[23]-.*\.jsx$/.test(x))) {
    for (const m of read(f).matchAll(/^function (PP[A-Z]\w+)/gm)) {
      assert.ok(!seen[m[1]], m[1] + ' is in both ' + seen[m[1]] + ' and ' + f);
      seen[m[1]] = f;
    }
  }
});

test('signals are kept for the panel', () => { assert.match(read('live-ws.js'), /window\.PP_SIGNALS/); });

test('the feed reads every chart symbol form', () => {
  const feed = require('../tv-broker-feed');
  for (const x of ['MNQ1!', 'CME_MINI_DL:MNQ1!', 'MNQZ6']) assert.strictEqual(feed.pointValueFor(x), 2, x);
});
