// 2026-11-25 compact desk (Anoop approved the before/after layout, "use your recommendation"): the chat and the box
// you type in fit a 1440 x 900 screen. One thinner header row, one status line (the worst alert OR the READY rail,
// never both), and the tabs on a bar directly on top of the chat with Chat first. Source pins; the page's Babel
// compile is covered by the other desk tests.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const UI = path.join(__dirname, '../renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const shell = read('v2-shell.jsx'), html = read('Workspace live.html'), tabs = read('v3-tabs5.jsx'), chat = read('v3-chat.jsx'), rail = read('v3-rail.jsx'), tour = read('v2-tour.jsx');
const bar = shell.slice(shell.indexOf('function V2TopBar('), shell.indexOf('function V2Alarms('));

test('one thinner header row: 44 px, no Feed button, no theme button, Settings still visible', () => {
  assert.match(bar, /<header style=\{\{height:44,/);
  assert.doesNotMatch(bar, /data-tour="feed"/, 'Feed is folded into Guards');
  assert.match(bar, /\.\.\.feedMenu\]\}\/><\/span>/, 'the live-data checks are in the Guards menu');
  assert.match(bar, /\{wide\?<>\{settingsBtn\}\s*<span data-tour="tour-btn"><VMenu label="⋯ More"/, 'Settings, then ⋯ More: no Rulebook or theme button between');
  assert.equal((bar.match(/label:mode==='light'\?'Dark mode':'Light mode',onClick:onToggleMode/g) || []).length, 2, 'the theme is in both ⋯ menus');
});

test('the live desk passes no tabs to the header; the tab bar sits on top of the chat with Chat first', () => {
  assert.doesNotMatch(html, /tabs=\{PP_TABS5\}/);
  const tb = shell.slice(shell.indexOf('function PPTabBar('), shell.indexOf('function V2Alarms('));
  assert.match(tb, /function PPTabBar\(\{tab,setTab,right\}\)/);
  assert.match(tb, /\[PP_CHAT_TAB,\.\.\.\(window\.PP_TABS5\|\|\[\]\)\]\.map/, 'Chat is the first tab, then the five');
  assert.match(tb, /data-tour="tabs"/);
  assert.doesNotMatch(tabs, /PPTabBar/, 'the tab bar is shell chrome; nothing in the five tabs switches the tab');
  assert.match(html, /<Chat msgs=\{msgs\} setMsgs=\{setMsgs\} notify=\{notify\} go=\{go\} bar=\{tabBar\}\/>/);
});

test('Jessi’s title row goes on the live desk; Mode and Open strip move to the bar', () => {
  assert.match(chat, /\{bar&&bar\(<><PPCoachMeter\/>\{modeCtl\}<\/>\)\}/);
  assert.match(chat, /\{!bar&&<div[^\n]*reads every tab, the ledger and the live chart/, 'the title row only shows without a bar');
  assert.match(chat, /const modeCtl=[^\n]*VSeg options=\{\['Standard','Scalper'\]\}[\s\S]{0,900}▣ Open strip/);
});

test('a tab has no header row of its own: Customize and New window are on the bar, Chat replaces Back to chat', () => {
  const panel = html.slice(html.indexOf('if(tab!==\'chat\'){'), html.indexOf('return <div style={{height:\'100%\''));
  assert.match(panel, /\{tabBar\(<>\{LIVE&&isDesk&&<button[^\n]*⚙ Customize/);
  assert.match(panel, /↗ New window/);
  assert.doesNotMatch(panel, /Back to chat/);
});

test('one status line: an alert takes it, otherwise the Status Rail; the replay banner still shows', () => {
  assert.match(html, /const topAlert=window\.PPAlertPriority\?window\.PPAlertPriority\.pickAlert\(alertCtx\):null;/);
  assert.ok(html.indexOf('<V2Alarms ctx={alertCtx}') > html.indexOf('<V2TopBar '), 'the line sits under the header');
  assert.match(html, /<PPStatusRail [^>]*line=\{!topAlert\}\/>/);
  assert.match(rail, /function PPStatusRail\(\{t,today,onTab,line=true\}\)/);
  assert.match(rail, /\{rp&&<div role="status" data-replay="1"/, 'the replay banner is not behind line');
  assert.match(rail, /\{line&&<div aria-label="Status Rail"[^\n]*height:32,[^\n]*flexWrap:'nowrap'/);
  assert.match(shell, /minHeight:32,boxSizing:'border-box',padding:'3px 16px'/, 'the alert line is the same height');
});

test('the day-stop screen, toasts and rules banner are still on the page', () => {
  for (const s of ['{LIVE&&<PPDayStopOverlay/>}', '<V2Toasts items={toasts}', '{LIVE&&<PPRulesBanner onFix=']) assert.ok(html.includes(s), s);
});

test('the tour points at the new places', () => {
  assert.match(tour, /The tabs, on top of the chat/);
  assert.match(tour, /Re-run the checks from the Guards menu/);
  assert.doesNotMatch(tour, /Feed menu|\? Tour in the top bar/);
  assert.match(tour, /Guided tour in ⋯ More/);
});
