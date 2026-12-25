// node --test test/rulebook-display-sweep.test.js
// One rulebook, Task 4: a rule the cloud trader has not set reads "not set" wherever a person (or an agent) reads it,
// never the off value the checks see (1e9) and never a default the check does not use. Every display site routes the
// value through user-rulebook.js limitText (window.PPLimitText on the page, defined in defaults.js), which knows the off value and maps a rules key
// (perTradeMaxLoss, cooldownMinutes, dayStop.eval, a day plan's maxTrades) to the rulebook row in rules.notSet.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ur = require('../user-rulebook');

const APP = path.join(__dirname, '..');
const UI = path.join(APP, 'renderer', 'design', 'ui_kits', 'payoutpartner');

test('limitText says not set for an unset or sentinel rule', () => {
  assert.equal(ur.limitText({ notSet: ['sizeCap'], sizeCap: ur.OFF }, 'sizeCap'), 'not set');
  assert.equal(ur.limitText({ notSet: [], tradesPerDay: 1e9 }, 'tradesPerDay'), 'not set');
  assert.equal(ur.limitText({ notSet: [], tradesPerDay: 4 }, 'tradesPerDay'), '4');
});

test('limitText maps a rules key to its rulebook row, so both forms read not set', () => {
  // An unset size cap may hold the firm's maximum, not the off value: notSet still decides.
  assert.equal(ur.limitText({ notSet: ['sizeCap'], sizeCap: 50 }, 'sizeCap'), 'not set');
  assert.equal(ur.limitText({ notSet: ['perTradeStopUsd'], perTradeMaxLoss: ur.OFF }, 'perTradeMaxLoss'), 'not set');
  // An unset break is 0, not a sentinel: only the row mapping can catch it.
  assert.equal(ur.limitText({ notSet: ['breakMinutes'], cooldownMinutes: 0 }, 'cooldownMinutes'), 'not set');
  assert.equal(ur.limitText({ notSet: ['maxHoldMinutes'], maxHoldSeconds: ur.OFF }, 'maxHoldSeconds'), 'not set');
  assert.equal(ur.limitText({ notSet: ['dayStopUsd'], dayStop: { eval: ur.OFF } }, 'dayStop.eval'), 'not set');
  assert.equal(ur.limitText({ notSet: ['giveback'], giveback: { armAtProfit: ur.OFF } }, 'giveback.armAtProfit'), 'not set');
  assert.equal(ur.limitText({ notSet: ['tradesPerDay'], maxTrades: ur.OFF }, 'maxTrades'), 'not set');
  assert.equal(ur.limitText({ tradesPerDay: Infinity }, 'tradesPerDay'), 'not set');
  assert.equal(ur.ROW_OF.perTradeMaxLoss, 'perTradeStopUsd');
});

test('limitText formats a set value, and the agent form says not to quote a number', () => {
  assert.equal(ur.limitText({ notSet: [], perTradeMaxLoss: 300 }, 'perTradeMaxLoss', (v) => '$' + v), '$300');
  assert.equal(ur.limitText({ notSet: ['sizeCap'], sizeCap: ur.OFF }, 'sizeCap', (v) => v + '/entry', ur.NOT_SET_FOR_AGENT),
    'not set by the trader (do not quote a number for it)');
});

test('the owner app reads exactly its own numbers (no notSet, every value under 1e8)', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
  for (const k of ['sizeCap', 'tradesPerDay', 'tradesPerSession', 'cooldownMinutes', 'perTradeMaxLoss', 'maxHoldSeconds', 'giveback.armAtProfit']) {
    const v = k.split('.').reduce((o, p) => o[p], rules);
    assert.equal(ur.limitText(rules, k), String(v), k);
  }
  assert.equal(ur.rulesForAgent(rules), rules, 'owner rules pass through untouched');
});

test('rulesForAgent swaps every unset rule for the do-not-quote words, and leaves set ones', () => {
  const r = ur.applyUnsetOff({ sizeCap: 2, tradesPerDay: 5, cooldownMinutes: 15, dayStop: { eval: 400 } },
    { styleValues: { tradesPerDay: 6 }, rulebook: {}, firmMaxContracts: null });
  const a = ur.rulesForAgent(r);
  assert.equal(a.tradesPerDay, 5, 'a set rule keeps its number (the style layer already wrote it)');
  for (const k of ['sizeCap', 'tradesPerSession', 'perTradeMaxLoss', 'maxHoldSeconds', 'cooldownMinutes']) assert.equal(a[k], ur.NOT_SET_FOR_AGENT, k);
  assert.equal(a.dayStop.eval, ur.NOT_SET_FOR_AGENT);
  assert.equal(a.giveback.armAtProfit, ur.NOT_SET_FOR_AGENT);
  assert.ok(!/1000000000|Infinity/.test(JSON.stringify(a)));
  assert.equal(r.sizeCap, ur.OFF, 'the checks keep the off value');
});

// On the page it lives in defaults.js (loaded first): live-data.js paints the first HUD before live-ws.js loads.
test('the page has the same rule as window.PPLimitText', () => {
  const src = fs.readFileSync(path.join(UI, 'defaults.js'), 'utf8');
  const start = src.indexOf('// PPLimitText:'), end = src.indexOf('// end PPLimitText');
  assert.ok(start > 0 && end > start, 'PPLimitText block is marked in defaults.js');
  const win = {};
  vm.runInNewContext(src.slice(start, end), { window: win });
  const cases = [
    [{ notSet: ['sizeCap'], sizeCap: 50 }, 'sizeCap'], [{ notSet: ['breakMinutes'], cooldownMinutes: 0 }, 'cooldownMinutes'],
    [{ notSet: ['tradesPerDay'], maxTrades: ur.OFF }, 'maxTrades'], [{ tradesPerDay: 4 }, 'tradesPerDay'],
    [{ notSet: ['perTradeStopUsd'], perTradeMaxLoss: ur.OFF }, 'perTradeMaxLoss'], [{ perTradeMaxLoss: 300 }, 'perTradeMaxLoss'],
  ];
  for (const [r, k] of cases) assert.equal(win.PPLimitText(r, k), ur.limitText(r, k), k);
  assert.deepEqual(Object.assign({}, win.PPLimitText.ROW_OF), ur.ROW_OF);
});

test('a guard dot reads off, not armed, when its rule is not set', () => {
  const src = fs.readFileSync(path.join(UI, 'live-ws.js'), 'utf8');
  const fn = src.slice(src.indexOf('function guardState'), src.indexOf('var hb = null'));
  assert.match(fn, /size: 'sizeCap', stop: 'perTradeStopUsd'/);
  assert.match(fn, /state: 'off'/);
});

// The sweep. KEYS is the brief's list plus maxTrades (the desk day plan's name for tradesPerDay).
const KEYS = 'sizeCap|tradesPerDay|tradesPerSession|cooldownMinutes|perTradeMaxLoss|maxHoldSeconds|armAtProfit|maxTrades';
const TPL = new RegExp('\\$\\{[^}]*\\.(' + KEYS + ')\\b[^}]*\\}', 'g');
const JSX = new RegExp('(?<![$\\w])\\{[^{}]*\\.(' + KEYS + ')\\b[^{}]*\\}', 'g');
// String concatenation: a key read straight into a string ('cap ' + r.sizeCap, r.sizeCap + ' per entry').
const CAT = new RegExp("\\+\\s*\\(?[\\w.]*\\.(" + KEYS + ")\\b(?!\\s*[<>=!*/-])|[\\w.]*\\.(" + KEYS + ")\\b\\)?\\s*\\+\\s*['\"]", 'g');
const SERVER_FILES = ['server.js', 'claude-agent.js', 'live-status.js', 'telegram-bot.js', 'jessi-app-data.js', 'pp-state.js', 'trade-receipt.js'];
const DESK_FILES = ['v2-left.jsx', 'v2-tabs.jsx', 'v3-desk.jsx', 'v3-payout.jsx', 'v3-rail.jsx', 'v3-strip.jsx', 'v3-thread.jsx',
  'v3-daily.jsx', 'live-ws.js', 'live-data.js', 'cockpit.js', 'rail-state.js', 'scorecard-facts.js', 'v3-receipts.jsx', 'v3-scorecard.jsx'];
// Deliberately left: the number is a size or count used only in arithmetic, a log line, or a guard event that can only
// happen against a real cap (a position over 1e9 cannot occur, so the oversize guard never speaks about the off value).
const LEFT = [
  "console.warn('[rules] sizeCap request ' + msg.data.sizeCap", // log of the requested value, not a rule
  "+ ' is over the cap of ' + rules.sizeCap",                   // trade-confirm refusal: only when size > cap
  "+ ' is over the cap ' + getActiveRules().sizeCap",           // same refusal, app_do path
  "' over cap ' + gs.sizeCap",                                  // the guard tried to reduce: size was over a real cap
  "+ ' ' + SW.plural() + ' will be reduced back to ' + cfg.sizeCap", "console.warn('[oversize] guard ARMED and ABLE TO ACT: positions over ' + cfg.sizeCap",
  "+ ' is within the cap of ' + cfg.sizeCap", "', cap ' + cfg.sizeCap", "+ ' against a cap of ' + cfg.sizeCap",
  "' vs cap ' + cfg.sizeCap", "+ ' -> ' + cfg.sizeCap", // guard acted: the position was over a real cap
  "' over the cap of ' + rules.sizeCap",
  "res.binding==='sizeCap'?'size cap '+res.sizeCap",            // size calculator: binds on the cap only when it is the smaller
  "'max loss & cap '+res.sizeCap",
  // live-ws.js guardState runs standalone (v3-guard-truth.test.js), so it cannot call PPLimitText: an off value
  // (>= 1e8) is dropped inline, and an unset size cap's dot is turned OFF in setGuardFrom.
  "(g.sizeCap && g.sizeCap < 1e8 ? ' above ' + g.sizeCap", "(g.sizeCap && g.sizeCap < 1e8 ? ' · cap ' + g.sizeCap",
];
function hitsIn(file, src, desk) {
  const out = [];
  src.split('\n').forEach((line) => {
    const ms = (line.match(TPL) || []).concat(line.match(CAT) || [], desk ? (line.match(JSX) || []) : []);
    ms.forEach((m) => {
      if (/limitText|PPLimitText|rulesForAgent/.test(m)) return;
      if (/limitText|PPLimitText/.test(line) && !m.startsWith('${')) return; // the line already routes its rule value
      if (LEFT.some((s) => line.includes(s))) return;
      out.push(file + ': ' + m.trim());
    });
  });
  return out;
}

test('no raw interpolation of a rule limit remains in what people read', () => {
  const re = new RegExp('\\$\\{[^}]*\\.(' + KEYS + ')\\b[^}]*\\}', 'g');
  const files = ['server.js', 'claude-agent.js', 'live-status.js', 'telegram-bot.js', 'jessi-app-data.js'];
  const hits = files.flatMap((f) => (fs.readFileSync(path.join(__dirname, '..', f), 'utf8').match(re) || []).filter((m) => !m.includes('limitText')).map((m) => f + ': ' + m));
  assert.deepEqual(hits, []);
});

test('no raw rule limit is concatenated into text on the server side or printed on the desk', () => {
  const hits = SERVER_FILES.flatMap((f) => hitsIn(f, fs.readFileSync(path.join(APP, f), 'utf8'), false))
    .concat(DESK_FILES.flatMap((f) => hitsIn(f, fs.readFileSync(path.join(UI, f), 'utf8'), true)));
  assert.deepEqual(hits, []);
});

test('an unset break is no break: nothing falls back to 15 minutes when the rule says 0', () => {
  const files = [['server.js', APP], ['pp-state.js', APP], ['live-ws.js', UI], ['v2-left.jsx', UI], ['v3-payout.jsx', UI], ['v3-rail.jsx', UI]];
  const hits = files.filter(([f, d]) => /cooldownMinutes\)?\s*\|\|\s*15/.test(fs.readFileSync(path.join(d, f), 'utf8'))).map(([f]) => f);
  assert.deepEqual(hits, []);
});

test('the desk day plan carries notSet, and an unset per-trade stop leaves stops-left unknown', () => {
  const src = fs.readFileSync(path.join(APP, 'pp-state.js'), 'utf8');
  assert.match(src, /notSet: rules\.notSet/);
  assert.match(src, /stopsLeft: .*limitText\(rules, 'perTradeMaxLoss'\)/);
});

test('the chat persona does not quote a per-trade stop, break or size number on a cloud desk', () => {
  const ca = require('../claude-agent');
  const cloud = ur.applyUnsetOff({ sizeCap: 2, perTradeMaxLoss: 300, cooldownMinutes: 15 },
    { styleValues: {}, rulebook: {}, firmMaxContracts: null });
  for (const mode of ['eval', 'funded']) {
    // The CURRENT DATE/TIME line carries seconds, so it is left out of the comparison.
    const noClock = (t) => t.split('\n').filter((l) => !l.startsWith('CURRENT DATE/TIME:')).join('\n');
    const owner = noClock(ca._debug.buildSystemPrompt(mode, {}));
    assert.equal(noClock(ca._debug.buildSystemPrompt(mode, {}, { sizeCap: 4, perTradeMaxLoss: 300 })), owner, 'owner rules change nothing');
    const p = ca._debug.buildSystemPrompt(mode, {}, cloud);
    assert.ok(!/\$300|\$200 per-trade|15-minute break|funded clamps to 2/.test(p), mode);
  }
  assert.match(ca._debug.buildSystemPrompt('funded', {}, cloud), /Per-trade stop: not set by the trader \(do not quote a number for it\)/);
  assert.match(ca._debug.buildSystemPrompt('funded', {}, cloud), /Break after a trade: not set by the trader \(do not quote a number for it\)/);
});

// Built surfaces, everything unset: no off value and no "Infinity" reaches what a person or agent reads.
const BASE = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
const CLOUD = ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, firmMaxContracts: null });
const SENTINEL = /1000000000|1e\+?9|Infinity/;

test('Now.md: an unset trade cap and size cap read not set', () => {
  const { renderNowMarkdown } = require('../live-status');
  const md = renderNowMarkdown({ mode: 'eval', feed: { dayPnl: 0, tradeCount: 2 }, rules: CLOUD, watchers: { rows: [] }, recent: [] }, Date.UTC(2026, 10, 18, 12));
  assert.ok(!SENTINEL.test(md), md);
  assert.match(md, /\| Trades \| 2 \/ not set \|/);
  assert.match(md, /\| Size cap \| not set \|/);
  const owner = renderNowMarkdown({ mode: 'eval', feed: { dayPnl: 0, tradeCount: 2 }, rules: BASE, watchers: { rows: [] }, recent: [] }, Date.UTC(2026, 10, 18, 12));
  assert.match(owner, /\| Trades \| 2 \/ 12 \|/);
  assert.match(owner, /\| Size cap \| 4 \|/);
});

test('desk state: day plan and rule rows say not set; the owner keeps his numbers', () => {
  const os = require('node:os');
  const { buildPpState } = require('../pp-state');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-rb-sweep-'));
  const st = buildPpState(d, {}, { rules: CLOUD, mode: 'eval' });
  assert.deepEqual(st.dayPlan.notSet, CLOUD.notSet);
  assert.equal(st.dayPlan.brk, 'not set');
  assert.equal(st.dayPlan.stopsLeft, null, 'stops left is unknown without a day stop or per-trade stop');
  const rows = JSON.stringify(st.rules);
  assert.ok(!SENTINEL.test(rows), rows);
  assert.match(rows, /\["Size cap","not set"/);
  assert.match(rows, /\["Trades per day","not set"/);
  assert.match(rows, /\["Max hold","not set"/);
  assert.match(rows, /\["Cooldown after loss","not set"/);
  const own = buildPpState(d, {}, { rules: BASE, mode: 'eval' });
  assert.equal(own.dayPlan.notSet, undefined);
  assert.ok(!('notSet' in JSON.parse(JSON.stringify(own.dayPlan))), 'owner payload has no notSet key on the wire');
  assert.equal(own.dayPlan.brk, '15 min after a loss');
  assert.match(JSON.stringify(own.rules), /\["Size cap","4 per entry"/);
});

test('Jessi status block: unset rules say not set by the trader, never a number', () => {
  const mod = require('../jessi-app-data.js');
  const api = mod.create({
    loadConfig: () => ({ accountSize: '50k', activeSlotId: null }), getActiveRules: () => CLOUD, loadRules: () => BASE,
    dataLoad: () => ({}), tradingDayStampIST: () => '2026-11-18', todayDayRowsNet: () => [], currentMode: 'eval',
    tvBrokerFeedState: { rows: [] },
  });
  const out = api.jessiAppGetData('status');
  assert.ok(!SENTINEL.test(out), out);
  assert.match(out, /size cap not set by the trader \(do not quote a number for it\)/);
  assert.match(out, /trade cap per session not set by the trader \(do not quote a number for it\) and per day not set by the trader/);
});

test('Telegram /rules on a cloud desk lists the trader\'s own rules, unset ones as not set', async () => {
  const bridge = require('../telegram-bot');
  const sent = [];
  const saved = { deps: bridge.deps, bot: bridge.bot, send: bridge._sendChunked };
  try {
    bridge.deps = { getCurrentMode: () => 'eval', getActiveRules: () => CLOUD };
    bridge._sendChunked = (id, text) => { sent.push(text); };
    await bridge._cmdRules(1, {});
  } finally { bridge.deps = saved.deps; bridge._sendChunked = saved.send; }
  assert.ok(!SENTINEL.test(sent[0]), sent[0]);
  assert.match(sent[0], /Max size per trade: not set/);
  assert.match(sent[0], /Per-trade stop: not set/);
  assert.match(sent[0], /Break after a trade: not set/);
});

test('the scalper and post-session contexts route their rule numbers through the agent words', () => {
  const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
  assert.match(src, /JSON\.stringify\(userRulebook\.rulesForAgent\(rules\), null, 2\)/);
  assert.match(src, /const lt = \(k\) => userRulebook\.limitText\(rules, k, undefined, userRulebook\.NOT_SET_FOR_AGENT\);/);
  assert.match(src, /buildSystemPrompt\(currentMode, undefined, getActiveRules\(\)\)/);
  assert.match(fs.readFileSync(path.join(APP, 'telegram-bot.js'), 'utf8'), /buildSystemPrompt\(mode, undefined, this\._rules\(\)\)/);
});

test('the oversize guard words an unset size cap as not set, and the owner\'s cap exactly as before', () => {
  const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('function capWords('), src.indexOf('// The whole truth about the guard'));
  const run = (rules) => vm.runInNewContext(fn + '; capWords', { userRulebook: ur, getActiveRules: () => rules });
  const cloud = run({ notSet: ['sizeCap'] });
  assert.equal(cloud(ur.OFF, 'alerts you above '), 'size cap not set');
  assert.equal(cloud(50, 'Your ', '-contract cap is NOT being enforced', 'Your size cap is not set'), 'Your size cap is not set');
  const owner = run({ sizeCap: 4 });
  assert.equal(owner(4, 'Your ', '-contract cap is NOT being enforced', 'Your size cap is not set'), 'Your 4-contract cap is NOT being enforced');
  assert.equal(owner(4, 'armed and able to reduce to ', '', 'armed · size cap not set'), 'armed and able to reduce to 4');
});

// ── Fix round 1 ──────────────────────────────────────────────────────────────
const goGate = require('../core/go-gate');
const WEB400 = { yellow: -200, red: -300, hard: -400 }; // what connector-results.dayTiersFromWeb makes of a $400 web row

test('cloud day stop: a fresh desk has no tiers (no -500), and the day stop reads not set', () => {
  const r = ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: null, firmMaxContracts: null });
  assert.equal(r.dailyLossTiers.hard, -ur.OFF);
  assert.equal(r.dailyLossTiers.yellow, -ur.OFF);
  assert.ok(!/-500|-350|-250/.test(JSON.stringify(r.dailyLossTiers)));
  assert.equal(ur.limitText(r, 'dailyLossTiers'), 'not set');
  assert.equal(ur.limitText({ notSet: r.notSet, dayStop: goGate.effectiveDayStop(r, 1000, 'EVAL') }, 'dayStop'), 'not set');
  assert.ok(r.notSet.includes('dayStopUsd'));
});

test('cloud day stop: the rulebook day stop makes the tiers (hard -300); the stricter of web and rulebook wins', () => {
  const book = ur.applyUnsetOff(BASE, { styleValues: { dayStopUsd: 300 }, rulebook: {}, webTiers: null, firmMaxContracts: null });
  assert.equal(book.dailyLossTiers.hard, -300);
  assert.deepEqual(book.dailyLossTiers, ur.dayStopTiers(300));
  assert.equal(goGate.effectiveDayStop(book, null, 'EVAL'), 300);
  const both = ur.applyUnsetOff(BASE, { styleValues: { dayStopUsd: 300 }, rulebook: {}, webTiers: WEB400, firmMaxContracts: null });
  assert.equal(both.dailyLossTiers.hard, -300);
  const webStricter = ur.applyUnsetOff(BASE, { styleValues: { dayStopUsd: 500 }, rulebook: {}, webTiers: WEB400, firmMaxContracts: null });
  assert.deepEqual(webStricter.dailyLossTiers, WEB400);
  assert.equal(webStricter.dayStop.eval, 400, 'the day stop the receipts read is the effective line');
  const webOnly = ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: WEB400, firmMaxContracts: null });
  assert.deepEqual(webOnly.dailyLossTiers, WEB400);
  assert.ok(!webOnly.notSet.includes('dayStopUsd'), 'a web firm line is a day stop: it does not read not set');
  assert.equal(ur.limitText({ notSet: webOnly.notSet, dayStop: goGate.effectiveDayStop(webOnly, null, 'EVAL') }, 'dayStop'), '400');
});

test('server: the cloud path hands applyUnsetOff the web tiers and reuses the one day-stop tier rule', () => {
  const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
  assert.match(src, /webTiers: webDayTiers, firmMaxContracts: firmMax, market \}/);
  assert.match(src, /dailyLossTiers: userRulebook\.dayStopTiers\(stop\)/);
  const start = src.indexOf('function dayStopForContext(');
  const fn = src.slice(start, src.indexOf('\n}', start));
  assert.match(fn, /1e8/, 'dayStopForContext makes no claim for an off tier');
});

test('day stop reads not set in Jessi\'s RULES line, Now.md and desk state on a fresh cloud desk', () => {
  const r = ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: null, firmMaxContracts: null });
  const mod = require('../jessi-app-data.js');
  const api = mod.create({
    loadConfig: () => ({ accountSize: '50k', activeSlotId: null }), getActiveRules: () => r, loadRules: () => BASE,
    dataLoad: () => ({}), tradingDayStampIST: () => '2026-11-18', todayDayRowsNet: () => [], currentMode: 'eval', tvBrokerFeedState: { rows: [] },
  });
  const out = api.jessiAppGetData('status');
  assert.match(out, /daily loss tiers not set by the trader \(do not quote a number for it\)/);
  assert.ok(!SENTINEL.test(out) && !/-500\//.test(out), out);
  const { renderNowMarkdown } = require('../live-status');
  const md = renderNowMarkdown({ mode: 'eval', feed: { dayPnl: -50, tradeCount: 1 }, rules: r, watchers: { rows: [] }, recent: [] }, Date.UTC(2026, 10, 18, 12));
  assert.ok(!SENTINEL.test(md) && !/BREACHED/.test(md), md);
  assert.match(md, /## Loss tiers\s+Not set/);
  const os = require('node:os');
  const st = require('../pp-state').buildPpState(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-rb-ds-')), {}, { rules: r, mode: 'eval' });
  assert.ok(!SENTINEL.test(JSON.stringify(st.rules)), JSON.stringify(st.rules));
  assert.match(JSON.stringify(st.rules), /\["Daily loss tiers","not set"/);
  assert.equal(ur.limitText(st.dayPlan, 'dayStop'), 'not set');
});

test('Telegram /rules reads the desk\'s effective day stop', async () => {
  const bridge = require('../telegram-bot');
  const run = async (rules) => {
    const sent = []; const saved = { deps: bridge.deps, send: bridge._sendChunked };
    try { bridge.deps = { getCurrentMode: () => 'eval', getActiveRules: () => rules }; bridge._sendChunked = (id, t) => { sent.push(t); }; await bridge._cmdRules(1, {}); }
    finally { bridge.deps = saved.deps; bridge._sendChunked = saved.send; }
    return sent[0];
  };
  assert.match(await run(ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: null })), /Day stop: not set/);
  assert.match(await run(ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: WEB400 })), /Day stop: \$400/);
  assert.match(fs.readFileSync(path.join(APP, 'telegram-bot.js'), 'utf8'), /goGate\.effectiveDayStop\(/);
});

test('cloud autoProtection: the per-trade stop row owns it (set -> its stop, unset -> disabled)', () => {
  const ap = { enabled: true, eval: { stopLossUsd: 200, takeProfitUsd: 400 }, funded: { stopLossUsd: 200, takeProfitUsd: 400 } };
  const off = ur.applyUnsetOff({ autoProtection: ap }, { styleValues: {}, rulebook: {} });
  assert.equal(off.autoProtection.enabled, false);
  const set = ur.applyUnsetOff({ autoProtection: ap }, { styleValues: { perTradeStopUsd: 150 }, rulebook: {} });
  assert.equal(set.autoProtection.enabled, true, 'enabled kept as the file has it');
  for (const s of ['eval', 'funded']) assert.equal(set.autoProtection[s].stopLossUsd, 150);
  for (const s of ['eval', 'funded']) assert.equal(set.autoProtection[s].takeProfitUsd, null, 'no target row: the old starter 400 is dropped');
  assert.equal(set.autoProtection.takeProfitUsd, null);
  // A starter desk has no target: no target is no target (never "blind").
  const bare = ur.applyUnsetOff({ autoProtection: { eval: { breakEvenAtUsd: 0 } } }, { styleValues: { perTradeStopUsd: 150 }, rulebook: {} });
  assert.equal(bare.autoProtection.eval.stopLossUsd, 150);
  assert.equal(bare.autoProtection.eval.takeProfitUsd, null);
  assert.equal(bare.autoProtection.funded.stopLossUsd, 150);
  assert.equal(ap.eval.stopLossUsd, 200, 'input not mutated');
  // Jessi's survival math no longer quotes the starter's $200 when the per-trade stop is unset.
  const mod = require('../jessi-app-data.js');
  const cloud = ur.applyUnsetOff(Object.assign({}, BASE, { autoProtection: ap }), { styleValues: {}, rulebook: {} });
  const out = mod.create({ loadConfig: () => ({ accountSize: '50k' }), getActiveRules: () => cloud, loadRules: () => BASE, dataLoad: () => ({}),
    tradingDayStampIST: () => '2026-11-18', todayDayRowsNet: () => [], currentMode: 'eval', tvBrokerFeedState: { rows: [] } }).jessiAppGetData('status');
  assert.ok(!/per-trade stop, a 4-loss/.test(out), out);
});

test('the starter rulebooks ship no personal per-trade stop or target', () => {
  for (const f of ['rules.starter.json', 'rules.starter.forex.json']) {
    const st = JSON.parse(fs.readFileSync(path.join(APP, '..', 'cloud', 'desk', f), 'utf8'));
    const ap = st.autoProtection || {};
    assert.equal(ap.enabled, undefined, f);
    for (const s of ['eval', 'funded']) {
      assert.equal((ap[s] || {}).stopLossUsd, undefined, f + ' ' + s);
      assert.equal((ap[s] || {}).takeProfitUsd, undefined, f + ' ' + s);
    }
  }
});

test('trade receipt: an unset rule is no check, with a "not set" label and no off value', () => {
  const { buildReceipt } = require('../trade-receipt');
  const rules = ur.applyUnsetOff(BASE, { styleValues: {}, rulebook: {}, webTiers: null });
  const row = { t: 1, x: 2, side: 'LONG', size: 2, symbol: 'MNQZ6', pnl: -40, hold: 120, stopWorked: true, addedToLoser: false };
  const r = buildReceipt({ row, rules, dayRows: [{ t: 0, x: 0.5, pnl: -10 }, row], sessionRows: [row], plans: [] });
  const text = JSON.stringify(r);
  assert.ok(!SENTINEL.test(text), text);
  for (const id of ['size', 'hold', 'tradesDay', 'tradesSession', 'break', 'perTradeStop', 'dayStop']) {
    const c = r.checks.find((x) => x.id === id);
    assert.equal(c.ok, null, id); assert.equal(c.notSet, true, id); assert.match(c.label, /not set/, id);
  }
  assert.equal(r.limits.perTradeMaxLoss, null);
  const F = require('../renderer/design/ui_kits/payoutpartner/scorecard-facts.js');
  assert.equal(F.factOf(r.checks.find((x) => x.id === 'size'), r, rules), null);
  const owner = buildReceipt({ row, rules: BASE, dayRows: [row], sessionRows: [row], plans: [] });
  assert.equal(owner.checks.find((x) => x.id === 'size').label, 'Size 2 of 4');
  assert.ok(!owner.checks.some((c) => c.notSet));
  const ui = fs.readFileSync(path.join(UI, 'v3-receipts.jsx'), 'utf8') + fs.readFileSync(path.join(UI, 'v3-scorecard.jsx'), 'utf8');
  assert.match(ui, /c\.ok===null&&!c\.notSet/);
  assert.match(ui, /filter\(c=>!c\.notSet\)/);
});

test('THE LOOP survival math: an unset per-trade stop is 0, never 1e9', () => {
  assert.match(fs.readFileSync(path.join(APP, 'server.js'), 'utf8'), /userRulebook\.limitText\(rSurv, 'perTradeMaxLoss', \(v\) => Number\(v\) \|\| 0, 0\)/);
});

// ── Fix round 2 ──────────────────────────────────────────────────────────────
test('desk state: per-trade stop SET and day stop unset gives no day stop, done-at or stops left', () => {
  const os = require('node:os');
  const r = ur.applyUnsetOff(Object.assign({}, BASE, { perTradeMaxLoss: 200 }), { styleValues: { perTradeStopUsd: 200 }, rulebook: {}, webTiers: null });
  assert.ok(!r.notSet.includes('perTradeStopUsd') && r.notSet.includes('dayStopUsd'));
  const st = require('../pp-state').buildPpState(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-rb-r2-')), {}, { rules: r, mode: 'eval' });
  assert.equal(st.dayPlan.stopsLeft, null);
  assert.equal(st.dayPlan.dayStop, null);
  assert.equal(st.dayPlan.doneAt, null);
  assert.ok(!/5000000/.test(JSON.stringify(st.dayPlan)), JSON.stringify(st.dayPlan)); // sizeCap/maxTrades stay raw numbers for the knobs; the page prints them via PPLimitText
  assert.equal(ur.limitText(st.dayPlan, 'dayStop'), 'not set');
  const own = require('../pp-state').buildPpState(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-rb-r2o-')), {}, { rules: BASE, mode: 'eval' });
  assert.ok(own.dayPlan.dayStop > 0 && own.dayPlan.doneAt === own.dayPlan.dayStop, 'owner keeps his day stop');
});

test('protection alarms name only the stop for a stop-only band; the owner text is unchanged', () => {
  const pp = require('../position-protection');
  assert.equal(pp.bandText({ stopLossUsd: 150, takeProfitUsd: null }), '-$150');
  assert.equal(pp.bandText({ stopLossUsd: 200, takeProfitUsd: 600 }), '-$200 / +$600');
  const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
  assert.match(src, /message: 'PROTECTION BLIND — ' \+ verdict\.reason \+ '\. The ' \+ positionProtection\.bandText\(lv\)/);
  assert.match(src, /telegramBot\.notify\('⚠ PROTECTION BLIND — the ' \+ positionProtection\.bandText\(lv\)/);
  assert.ok(!/lv\.takeProfitUsd \+ \(lv\.orderMatched/.test(src));
  // The BLIND alarm as a cloud desk would send it.
  const lv = ur.applyUnsetOff({ autoProtection: { enabled: true } }, { styleValues: { perTradeStopUsd: 150 }, rulebook: {} }).autoProtection;
  const msg = 'PROTECTION BLIND — x. The ' + pp.bandText(pp.resolveAutoProtection(lv, 'eval')) + ' band cannot be enforced right now.';
  assert.equal(msg, 'PROTECTION BLIND — x. The -$150 band cannot be enforced right now.');
});

test('cloud desk: file loss tiers never block the web row (dayTiersFromWeb itself unchanged)', () => {
  const cr = require('../connector-results');
  const rows = [{ account: 'A1', daily_stop: 400 }];
  assert.equal(cr.dayTiersFromWeb(rows, 'A1', { dailyLossTiers: { hard: -500 } }), null, 'unchanged: a file with tiers blocks it');
  assert.deepEqual(cr.dayTiersFromWeb(rows, 'A1', {}), { yellow: -200, red: -300, hard: -400 }, 'what the cloud path now passes');
  const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
  assert.match(src, /dayTiersFromWeb\(webRulesRows, webRulesAccount, CLOUD_DESK \? \{\} : \(file \|\| \{\}\)\)/);
  // And the web tiers then win over the leaked file tiers in the cloud rules.
  const r = ur.applyUnsetOff(Object.assign({}, BASE, { dailyLossTiers: { yellow: -250, red: -350, hard: -500 } }),
    { styleValues: {}, rulebook: {}, webTiers: cr.dayTiersFromWeb(rows, 'A1', {}) });
  assert.equal(r.dailyLossTiers.hard, -400);
});

test('the funded hard stop control is hidden on a cloud desk', () => {
  const par = fs.readFileSync(path.join(UI, 'v3-parity.jsx'), 'utf8');
  assert.match(par, /function PPHardStop\(\{notify\}\)\{if\(window\.PP_CLOUD\)return null;/);
  assert.match(fs.readFileSync(path.join(UI, 'v3-tabs5.jsx'), 'utf8'), /\{L&&!window\.PP_CLOUD&&<PPCell span=\{4\}>\{ppScoped\('rules',<PPHardStop/);
});

// Task 5 fix round 1: the Status Rail read "Flat · 0 of 1000000000 trades" on a fresh cloud desk (everything unset).
test('the Status Rail never shows the off value for an unset trades-per-day rule', () => {
  const { railState } = require('../renderer/design/ui_kits/payoutpartner/rail-state.js');
  const unset = { tradesToday: 0, dayPnl: 0, breakLeftSec: 0, checklistNeeded: false, atLevel: null, inTrade: null };
  for (const maxTrades of [ur.OFF, 1e9, Infinity, 0, null, undefined]) {
    const r = railState(Object.assign({}, unset, { maxTrades }));
    assert.equal(r.state, 'READY', String(maxTrades));
    assert.doesNotMatch(r.text, /1000000000|1e\+?9|Infinity|\d{9,}/, String(maxTrades));
    assert.match(r.text, /No open trade · 0 trades · no day limit set/, String(maxTrades));
  }
  // an unset limit never reads as a day that is done, however many trades
  assert.equal(railState(Object.assign({}, unset, { maxTrades: ur.OFF, tradesToday: 7 })).state, 'READY');
  // the page routes the day plan's maxTrades through PPLimitText before the rail sees it
  const rail = fs.readFileSync(path.join(UI, 'v3-rail.jsx'), 'utf8');
  assert.match(rail, /maxTrades:PPLimitText\(/);
});
