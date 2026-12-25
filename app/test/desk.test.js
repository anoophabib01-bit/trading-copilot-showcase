'use strict';
// 2026-11-03 desk: Today, Review, Rules and Overview are customizable, answer when
// closed, and use the width in columns. From the source text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fn = (src, name, next) => src.slice(src.indexOf(name), src.indexOf(next, src.indexOf(name) + name.length));

test('a section hides only inside a desk, keeps hooks before its early return, and answers with a dot', () => {
  const shell = read('v2-shell.jsx');
  const f = fn(shell, 'function Fold(', 'function DeskItem(');
  assert.match(f, /React\.useContext\(PPDeskCtx\)/);
  assert.ok(f.indexOf('React.useState') < f.indexOf('return null'), 'hooks run before the hidden early return');
  assert.match(f, /if\(hidden&&!desk\.customizing\)return null;/);
  assert.match(f, /\{dot&&<span/);
  assert.match(f, /ppFoldMem\.set\(key,v\)/, 'open or closed is remembered');
  assert.doesNotMatch(read('v2-left.jsx'), /<PPDesk|PPDeskCtx/, 'the left panel is never part of the desk');
});

test('the server saves hidden sections in the config, keyed by the tab each block came from', () => {
  const c = fn(SRC, "case 'desk-get':", "case 'user-levels-get':");
  assert.match(c, /\^\(overview\|today\|review\|rules\|checklist\|journal\|accounts\):/);
  assert.match(c, /cfg\.deskHidden = hidden\.slice\(-300\);\s*saveConfig\(cfg\);/);
  assert.match(read('live-ws.js'), /setDesk: function \(key, hidden\)/);
});

test('the page wraps all five tabs in the desk, puts Customize on the tab bar and widens the panels', () => {
  const html = read('Workspace live.html');
  assert.match(html, /const isDesk=!!PP_TAB_MAP\[tab\];/);
  assert.match(html, /\{deskCust\?'Done':'⚙ Customize'\}/);
  assert.match(html, /isDesk\?<PPDesk tab=\{tab\} scopes=\{PP_TAB_SCOPES\[tab\]\} open /);
  assert.match(html, /src="v3-tabs5\.jsx"/);
  // 2026-11-25: wider still: a tab fills the chat's column (no centred max width; desk-chat-column.test.js).
  assert.match(html, /data-tab-column="1" style=\{\{flex:1,overflow:'auto',padding:'0 20px'\}\}/);
  assert.match(html, /src="v3-desk\.jsx"/);
  assert.match(read('v3-desk.jsx'), /section\{mine===1\?'':'s'\} hidden · Show/, 'hidden sections wait behind one line');
});

test('Today is Before, During and After in that order, and only highlights the current one', () => {
  const t = fn(read('v2-tabs.jsx'), 'function Today2(', 'function CkField(');
  const b = t.indexOf('title="Before"'), d = t.indexOf('title="During"'), a = t.indexOf('title="After"');
  assert.ok(b > 0 && b < d && d < a, 'fixed trading order');
  assert.match(t, /now=\{ph==='before'\}/);
  assert.match(t, /const ph=usePPPhase\(\);/);
  assert.ok(t.indexOf('const ph=usePPPhase();') < t.indexOf("if(state==='empty')"), 'the hook runs before the early return');
  assert.match(fn(read('v2-tabs.jsx'), 'function PPTodayTrades(', 'function PPTodayTicket('), /sub=\{L\?\(TR\.length\?TR\.length\+' today · net '\+fmtS\(trNet\)/, 'Trades answers with net and worst');
  assert.match(read('v3-rail.jsx'), /window\.PP_RAIL_STATE=r\.state/);
});

test('Review leads with the summary, then Money, Process, Patterns and a full-width Deep dive', () => {
  const r = fn(read('v2-tabs.jsx'), 'function Review2(', '/* Rules');
  assert.match(r, /<DeskItem id="summary" title="Summary"><PPSummary\/><\/DeskItem>/);
  const m = r.indexOf('title="Money"'), p = r.indexOf('title="Process"'), pa = r.indexOf('title="Patterns"'), dd = r.indexOf('title="Deep dive"');
  assert.ok(m > 0 && m < p && p < pa && pa < dd);
  assert.match(r, /title="Deep dive" hint="trade by trade" full>/);
  for (const s of ['<PPReviewStats/>', '<PPReviewCalendar/>', '<PPReviewForensics/>', '<OddsCalibration/>', '<PPRedDays/>', '<PPWeekTools notify={notify}/>']) assert.ok(r.includes(s), 'nothing removed: ' + s);
});

test('Rules leads with today against your rules, then your limits beside the Library', () => {
  const r = fn(read('v2-tabs.jsx'), 'function Rules2(', '/* Accounts');
  assert.match(r, /function Rules2\(\{notify,today\}\)/);
  assert.ok(r.indexOf('<PPRuleSheet today={today}/>') < r.indexOf('<PPRulebookLive'));
  assert.ok(r.indexOf('title="Your limits and lessons"') < r.indexOf('title="Library"'));
  assert.ok(r.indexOf('<PPRulesBasics/>') > r.indexOf('title="Library"'), 'reading sits in the Library');
  assert.match(r, /<PPRulebookDocs\/>/);
  assert.match(read('v3-parity.jsx'), /function PPRulebook\(\{notify\}\)\{return <><PPHardStop notify=\{notify\}\/><PPRulebookDocs\/><\/>;\}/);
  const sheet = fn(read('v3-desk.jsx'), 'function PPRuleSheet(', 'Object.assign(window');
  for (const k of ["'Day stop'", "'Trades'", "'Size cap'", "'Per-trade loss'", "'Break'", "'One instrument'"]) assert.ok(sheet.includes(k), k);
});

test('Overview tiles and the Levels card can be hidden too, keeping their grid span', () => {
  const t = read('v2-tabs.jsx');
  assert.match(t, /const tile=\(id,title,children,span\)=><DeskItem key=\{id\} id=\{'tile-'\+id\} title=\{title\} span=\{span\}>/);
  assert.match(read('v2-shell.jsx'), /style=\{\{gridColumn:span,position:'relative'/);
});

test('the rule sheet reads the Rulebook active style, so it never disagrees with it', () => {
  const sheet = read('v3-desk.jsx').slice(read('v3-desk.jsx').indexOf('function PPRuleSheet('));
  assert.match(sheet, /rb\.styles\[rb\.activeStyle\]/);
  for (const k of ['dayStopUsd', 'tradesPerDay', 'perTradeStopUsd', 'breakMinutes', 'breakAfterLossOnly']) assert.ok(sheet.includes("fv('" + k + "')"), k);
});
test('the rule sheet looks fields up by their "field" name, as the Rulebook sends them', () => {
  assert.match(read('v3-desk.jsx'), /\(st\.fields\|\|\[\]\)\.find\(f=>f\.field===k\)/);
});
