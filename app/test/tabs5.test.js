'use strict';
// 2026-11-04 V3 By Question: five tabs that answer their own question, a NOW marker that
// follows the trading day, and old tab names that still land in the right place.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const babel = require('../renderer/design/vendor/babel.min.js');

// Runs v3-tabs5.jsx with stub globals so the answers can be checked against real inputs.
function load(win) {
  const code = babel.transform(read('v3-tabs5.jsx'), { presets: ['react'] }).code;
  const ctx = Object.assign({
    React: { createElement: () => null, useState: (v) => [v, () => {}], useEffect: () => {}, useRef: () => ({}), useLayoutEffect: () => {} },
    v2: {}, PP: {}, usePPPhase: () => 'before', usePPReceipts: () => [],
    fmtS: (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US'),
    ppClockDays: (e) => (e.days === 0 ? 'Reached' : e.days == null ? 'No date' : '~' + e.days + ' days'),
    ppCooldownLeft: () => 0, ppSessionWindow: () => null, ppNextSession: () => 'NY 20:00',
    ppRulesFit: () => null, recovery: () => ({ fees: 0, pay: 0, pct: 0 }),
  }, win);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}

test('the tab bar is Money, Process, Market, Setup, Accounts, in that order, each with its question', () => {
  const w = load({});
  assert.deepEqual(Object.keys(w.PP_TAB_MAP), ['money', 'process', 'market', 'setup', 'accounts']);
  assert.deepEqual(Object.values(w.PP_TAB_MAP).map((t) => t.q), ['making it?', 'following rules?', 'price now', 'settings', 'your comeback']);
});

test('every old tab name lands on its new tab, and chat stays chat', () => {
  const w = load({});
  const want = { overview: 'money', journal: 'money', today: 'market', checklist: 'process', review: 'process', rules: 'setup', accounts: 'accounts', chat: 'chat', money: 'money' };
  for (const [from, to] of Object.entries(want)) assert.equal(w.ppTabOf(from), to, from);
  const html = read('Workspace live.html');
  // Both pins moved from the exact line to the behaviour when the desk learned to reopen where the trader left
  // off (2026-11-19): setTab still maps old names through ppTabOf, and the opening screen still honours ?tab=.
  assert.match(html, /const setTab=t=>\{const v=ppTabOf\(t\);/, 'every tab change still maps old names');
  assert.match(html, /openAt\(\{asked:q\.get\('tab'\)[\s\S]*?home:'chat'/, 'a saved ?tab= URL lands too, and it wins over the remembered screen');
  assert.match(html, /ppTabOf\(window\.PPLastPlace\.openAt\(/, 'the opening screen is mapped through ppTabOf as well');
});

test('NOW follows the trading day: Process before NY, Market in a trade, Money after', () => {
  const w = load({});
  assert.deepEqual({ ...w.PP_PHASE_TAB }, { before: 'process', during: 'market', after: 'money' });
});

test('no answer is invented: without live data the tab shows its question', () => {
  const w = load({});
  for (const id of Object.keys(w.PP_TAB_MAP)) assert.equal(w.ppTabAnswer(id, Date.now()), null, id);
});

test('Process counts the rules today’s receipts actually missed', () => {
  const w = load({ PP_LIVE: true, PP_RECEIPTS: [
    { grade: 'C', closedAt: 2, checks: [{ id: 'size', ok: false }, { id: 'break', ok: false }, { id: 'hold', ok: true }] },
    { grade: 'B', closedAt: 1, checks: [{ id: 'size', ok: false }, { id: 'stop', ok: null }] },
  ], PPScorecardFacts: { dayGrades: () => 'B C' } });
  const a = w.ppTabAnswer('process', Date.now());
  assert.equal(a.short, 'B C · 3 rules missed');
  assert.equal(a.tone, 'red');
  assert.equal(a.line, 'Not fully: 3 rules missed in 2 trades.');
  assert.equal(a.sub, 'Size over cap ×2 · Short break ×1', 'unknown checks never count as missed');
});

test('Process before any trade shows the checklist, and a clean day says so', () => {
  assert.equal(load({ PP_LIVE: true, PP_RECEIPTS: [], PP_CK_N: 4 }).ppTabAnswer('process', 0).short, 'checklist 4/12');
  const ok = load({ PP_LIVE: true, PP_RECEIPTS: [{ grade: 'A', checks: [{ id: 'size', ok: true }] }], PPScorecardFacts: { dayGrades: () => 'A' } }).ppTabAnswer('process', 0);
  assert.equal(ok.short, 'A · all kept');
  assert.equal(ok.tone, 'green');
});

test('Market reads the open trade first, then the break, then the session', () => {
  const inTrade = load({ PP_LIVE: true, PP_IN_TRADE: { side: 'long', size: 4, symbol: 'CME_MINI:MNQZ2026', openPnl: 186.4 } }).ppTabAnswer('market', 0);
  assert.equal(inTrade.short, 'Long 4 +$186');
  assert.equal(inTrade.tone, 'green');
  const brk = load({ PP_LIVE: true, ppCooldownLeft: () => 872 }).ppTabAnswer('market', 0);
  assert.equal(brk.short, 'break 14:32');
  assert.match(brk.sub, /a reminder, not a lock/i);
  assert.equal(load({ PP_LIVE: true }).ppTabAnswer('market', 0).short, 'next NY 20:00');
});

test('Setup turns red on a rules mismatch, and Money and Accounts read their live figures', () => {
  const R = { firm: 'Lucid Trading', product: 'LucidFlex 25K' };
  const mis = load({ PP_LIVE: true, PP: { activeRules: R }, ppRulesFit: () => ({ ok: false, A: { name: 'Demo 50K' }, R }) }).ppTabAnswer('setup', 0);
  assert.equal(mis.short, 'rules mismatch');
  assert.equal(mis.tone, 'red');
  const money = load({ PP_LIVE: true, PP: { clock: { you: { days: 76 }, rules: { days: 40 } } } }).ppTabAnswer('money', 0);
  assert.equal(money.short, '~76 days');
  const acc = load({ PP_LIVE: true, recovery: () => ({ fees: 1480.5, pay: 0, pct: 0 }) }).ppTabAnswer('accounts', 0);
  assert.equal(acc.short, 'recovery 0%');
});

test('the Armed setup banner stays on top of Market, and NOW only points, never switches the tab', () => {
  const src = read('v3-tabs5.jsx');
  const m = src.slice(src.indexOf('function PPMarketTab('), src.indexOf('function PPSetupTab('));
  assert.ok(m.indexOf('<PPArmedSetup notify={notify}/>') < m.indexOf('<PPVerdict id="market"/>'), 'banner is first');
  assert.match(m, /order:-3\}\}><PPArmedSetup/);
  assert.doesNotMatch(src, /setTab\(|goTab\(|PPGoTab\(/, 'nothing in the tabs changes the open tab');
});

test('every live block from the old tabs has a home, and the old tabs still render them', () => {
  const src = read('v3-tabs5.jsx');
  for (const b of ['<PPPayoutClock/>', '<PPScorecards', '<PPPerformance/>', '<Journal2', '<PPSummary/>', '<PPReviewWeekKPIs/>', '<PPReviewDayByDay/>',
    '<PPPreflight', '<PPRuleSheet', '<PPRulesEnforced/>', '<PPShadowLedger/>', '<PPReviewQuadrants/>', '<PPLessons', '<PPRulesAlignment', '<PPRedDays/>',
    '<PPSurvival/>', '<PPReviewInsights/>', '<PPReviewLossParts/>', '<PPReviewCommit/>', '<PPScorecard/>', '<PPWeekTools', '<PPForensicsDepth/>',
    '<PPPatternMemory/>', '<PPPastReviews/>', '<OddsCalibration/>', '<PPReviewForensics/>', '<PPSessions/>', '<PPArmedSetup', '<PPMarketBrief',
    '<PPSideBand/>', '<PPGoldBrief/>', '<PPFrameworkNow/>', '<PPLevelsLadder/>', '<PPLastExit/>', '<PPTodayTrades', '<PPBeforeTrade', '<PPTodayTicket/>',
    '<PPSignals/>', '<PPTodayMonitors', '<PPDailyNote', '<PPCoachNote', '<PPActiveRules', '<PPRulebookLive', '<PPHardStop', '<PPLadder',
    '<PPTradingMode', '<PPTodayPlaybooks', '<PPRulesBasics/>', '<PPFirmDirectory/>', '<PPRulebookDocs/>', '<Accounts2']) assert.ok(src.includes(b), 'missing ' + b);
  const tabs = read('v2-tabs.jsx');
  for (const b of ['<PPTodayTrades notify={notify}/>', '<PPReviewStats/>', '<PPRulesEnforced/>']) assert.ok(tabs.includes(b), 'old tab lost ' + b);
});

test('a moved block keeps its hide key, and heavy sections still load on first click', () => {
  const desk = read('v3-desk.jsx');
  assert.match(desk, /function PPDeskScope\(\{tab,children\}\)/);
  assert.match(desk, /const sc=scopes\|\|\[tab\];/);
  const shell = read('v2-shell.jsx');
  assert.match(shell, /desk&&desk\.open&&!lazy&&!PP_LAZY_FOLDS\.includes\(ppDeskKey\(title\)\)/);
  for (const k of ['market brief', 'gold brief', 'past sessions', 'past reviews', 'forensics', 'lifetime detail', 'journey']) assert.ok(shell.includes("'" + k + "'"), k);
});

test('less scrolling: tall cards show their top with Show all, reading starts closed, the Journal calendar is small', () => {
  const src = read('v3-tabs5.jsx');
  assert.match(src, /const PP_CLIP=400;/);
  assert.match(src, /const clip=tall&&!pin&&!full&&!open;/, 'NOW cards and full blocks are never cut');
  assert.match(src, /\{open\?'Show less ↑':'Show all ↓'\}/);
  assert.match(src, /<PPCell tour="journal" full>/);
  assert.match(src, /function PPCol\(\{span=6,pin,children\}\)/);
  const shell = read('v2-shell.jsx');
  for (const k of ['prop-firm basics', 'firm directory']) assert.ok(shell.includes("'" + k + "'"), k);
  assert.match(read('v3-parity.jsx'), /<Fold key=\{title\} title=\{title\} lazy /, 'reference docs start closed');
  assert.match(read('v2-journal.jsx'), /<Calendar days=\{dayRows\} compact\/>/);
  assert.match(read('TabJournal.jsx'), /minHeight:compact\?36:50/);
  assert.match(read('v3-scorecard.jsx'), /repeat\(auto-fit,minmax\(min\(460px,100%\),1fr\)\)/, 'two Scorecards a row on a wide screen');
});

test('Money has the calendar and the equity curve side by side in their own card, and the Journal no longer repeats them', () => {
  const t = read('v3-tabs5.jsx');
  const m = t.slice(t.indexOf('function PPMoneyTab('), t.indexOf('function PPProcessTab('));
  assert.match(m, /<DeskItem id="performance-views" title="Calendar and equity"><Journal2 notify=\{notify\} acct=\{acct\} part="perf"\/>/);
  assert.match(m, /<Journal2 notify=\{notify\} acct=\{acct\} part="main"\/>/);
  assert.ok(m.indexOf('part="perf"') < m.indexOf('part="main"'), 'the card sits above the Journal');
  const j = read('v2-journal.jsx');
  assert.match(j, /React\.useState\(part==='perf'\?'equity':'calendar'\)/, 'Equity is the default view on the card');
  assert.match(j, /if\(part==='perf'\)return <div data-tour="performance">/);
  assert.match(j, /\{part==='main'\?<>/, 'the main Journal drops its Performance views');
  const at = j.indexOf("if(part==='perf')return"), card = j.slice(at, j.indexOf('\n', at));
  assert.ok(card.includes('<Calendar days={dayRows} compact sel={selDay} onPick={setSelDay}/></div><div style={{minWidth:0}}>'), 'the calendar always shows, beside the switchable view');
  assert.doesNotMatch(card, /value:'calendar'/, 'the calendar is not one of the switch options');
});
