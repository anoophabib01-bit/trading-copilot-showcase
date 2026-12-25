'use strict';
// X4 / S5 (MASTER-PLAN, 2026-11-18). Paddle's acceptable use policy bans "trading signals and strategies". A
// customer (cloud) desk must give chart context only: never an entry, stop, target or GO on a setup. The owner's
// own desktop app is not a customer product and keeps every one of these.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const src = read('server.js');
const body = (start, end) => { const a = src.indexOf(start); assert.ok(a >= 0, start + ' not found'); return src.slice(a, src.indexOf(end, a)); };

// 2026-11-20 (Anoop): the SFP / Playbook B watcher was removed, so no raid or confirm alert can carry an entry or stop.

// G6 read-through (2026-11-18): the watcher alerts a cloud desk still sent with an entry or a direction call.
test('the SFP / Playbook B watcher and its alerts are gone from the desk', () => {
  assert.ok(!src.includes("type: 'playbook-b-signal'"));
  assert.ok(!src.includes("type: 'sfp-signal'"));
  assert.ok(!src.includes('function checkSFPSignal('));
});

test('Debate and Judge never run on a cloud desk, asked or automatic', () => {
  assert.match(src, /case 'debate-chat-send': if \(CLOUD_DESK \|\| !aiAvailable\(\)\) \{ replyWithoutAi\(ws, msg, 'debate-judge-done'\); break; \}/,
    'a typed debate gets the rules check, never a verdict');
  assert.match(body('function autoTriggerDebate(', '\n}\n'), /^function autoTriggerDebate\(phaseInfo, preGathered\) \{\n\s*if \(CLOUD_DESK\) return Promise\.resolve\(\);/);
  assert.match(body('function triggerPlaybookDebate(', '\n}\n'), /^function triggerPlaybookDebate\(fields\) \{\n\s*if \(CLOUD_DESK\) return Promise\.resolve\(\);/);
});

test('every agent on a cloud desk is told: context, never entries, stops, targets or direction', () => {
  const b = read('cloud-chart-brief.js');
  assert.match(b, /NO_SIGNALS/);
  const { brief } = require('../cloud-chart-brief');
  for (const t of [brief({ reads: { 240: 'bullish', 60: 'bullish', 15: 'bullish' }, gate: { ok: true, bias: 'bullish', confirmation: 'confirmed' } }, null, 'MetaTrader 5'),
    brief({ locked: false }, null, 'MetaTrader 5'), brief({ locked: true }, null, 'MetaTrader 5')]) {
    assert.match(t, /never an entry, a stop, a target or a call to buy or sell/);
  }
});

test('the Debate chip is hidden on a cloud desk', () => {
  const chat = read('renderer/design/ui_kits/payoutpartner/v3-chat.jsx');
  assert.match(chat, /const QA_SHOWN = window\.PP_CLOUD \? QA\.filter\(\(q\) => q\[2\] !== 'debate'\) : QA;/);
  assert.match(chat, /\{QA_SHOWN\.map\(/);
});

test('cloud desk alerts: no retrace entry, no reversal-bias call, no "ENTRY-RELEVANT" Power of 3 line', () => {
  assert.match(src, /\$\{CLOUD_DESK \? '' : ', watch for retrace entry'\}`;/, 'FVG alert');
  assert.match(src, /\(res\.detail && !CLOUD_DESK \? '\\n' \+ res\.detail : ''\)/, 'Power of 3 chat line');
  assert.match(src, /detail: CLOUD_DESK \? null : res\.detail,/, 'Power of 3 broadcast field');
});

test('cloud desk no-AI full analysis: no "Setup call" line; the owner app keeps it', () => {
  const nc = require('../no-ai-chart');
  const chart = { ask: { kind: 'analysis' }, frames: {}, reads: { 240: 'bullish', 60: 'bullish', 15: 'bullish' }, gate: { ok: true, bias: 'bullish', confirmation: 'confirmed' }, price: 100 };
  assert.doesNotMatch(nc.render({ ...chart, cloud: true }), /Setup call/);
  assert.match(nc.render(chart), /Setup call: needs AI\./);
});

test('the Full analysis chip on a cloud desk asks for bias and levels, not a setup', () => {
  for (const f of ['v2-tabs.jsx', 'v3-tabs5.jsx', 'v3-chat.jsx']) {
    const s = read('renderer/design/ui_kits/payoutpartner/' + f);
    const all = s.match(/Full analysis: read 4H, 1H and 15M structure[^']*'/g) || [];
    assert.ok(all.length > 0, f);
    for (const m of s.match(/window\.PP_CLOUD\?'Full analysis[^']*'/g) || []) assert.doesNotMatch(m, /setup/, f);
    assert.equal((s.match(/window\.PP_CLOUD\?'Full analysis/g) || []).length, all.length / 2, f + ': every chip send is split by PP_CLOUD');
  }
});

// X23 (Release decision 2026-11-18): the four G6 items left open, closed on a cloud desk only.
test('X23.1 armed-setup Telegram and STOP HIT / TAKE PROFIT stay off a cloud desk', () => {
  assert.match(src, /if \(!CLOUD_DESK\) telegramBot\.notify\(`📡 SETUP ARMED/);
  assert.match(body('function checkLiveTakeProfit(', '\n}\n'), /^function checkLiveTakeProfit\(\) \{\n\s*if \(CLOUD_DESK\) return;/, 'no STOP HIT / TAKE PROFIT on a plan');
});

test('X23.2 armed setup: the banner is hidden on a cloud desk and its payload carries no entry, stop or target', () => {
  const fn = body('function armedSetupForClient(', '\n}\n') + '\n}';
  const make = (cloud) => new Function('CLOUD_DESK', fn + '\nreturn armedSetupForClient;')(cloud);
  const setup = { playbook: 'B', direction: 'BULLISH', entry: 1, stop: 2, target: 3, targetR: 2, signalTs: 9 };
  const out = make(true)(setup);
  for (const k of ['entry', 'stop', 'target', 'targetR']) assert.ok(!(k in out), k + ' left in the cloud payload');
  assert.equal(out.signalTs, 9);
  assert.deepEqual(make(false)(setup), setup, 'the owner app keeps the full setup');
  assert.equal(make(true)(null), null);
  assert.match(src, /broadcast\(\{ type: 'armed-setup', setup: armedSetupForClient\(setup\) \}\);/);
  assert.match(src, /case 'armed-setup-get': send\(ws, \{ type: 'armed-setup', setup: armedSetupForClient\(readArmedSetup\(\)\) \}\);/);
  assert.match(read('renderer/design/ui_kits/payoutpartner/v3-daily.jsx'), /if\(!S\|\|window\.PP_CLOUD\)return null;/);
});

test('X23.3 Power of 3 chip on a cloud desk: neutral persona, NO_SIGNALS, the add-on read as data', () => {
  const p = require('../cloud-chart-brief').PO3_PERSONA;
  assert.ok(typeof p === 'string' && p.length > 200, 'cloud persona exists');
  assert.doesNotMatch(p, /Anoop|\bentry\b|\bentries\b|invalidation|\bstop\b|\btarget|\bbuy\b|\bsell\b|\blong\b|\bshort\b/i);
  assert.match(p, /describe market state only/i);
  const h = body('async function handleIctPo3(', '\n}\n');
  assert.match(h, /const dataContext = CLOUD_DESK \? cloudChartContext\(\) : await gatherPO3Context\(\);/);
  assert.match(h, /\(CLOUD_DESK \? cloudChartBrief\.PO3_PERSONA \+ '\\n\\n' \+ cloudChartBrief\.NO_SIGNALS : ICT_PO3_PERSONA\)/);
  assert.match(require('../cloud-chart-brief').NO_SIGNALS, /never an entry, a stop, a target or a call to buy or sell/);
});

test('X23.4 HTF band on a cloud desk describes the bias, never which side a playbook may fire; engulf says "pattern"', () => {
  const hs = require('../htf-status');
  const base = { htf: { ok: true, bias: 'bullish', structure15m: 'bullish', structure1h: 'bullish', confirmation: 'confirmed' }, watchers: [{ label: '1H', running: true }], nowMs: 1e12, lastBarMs: 1e12 - 60000 };
  const cloud = hs.buildStatus({ ...base, cloud: true });
  assert.doesNotMatch(cloud.headline + ' ' + cloud.evidence, /can only fire|Playbook|watchers are looking/);
  assert.match(cloud.evidence, /higher-timeframe bias reads BULLISH/);
  const none = hs.buildStatus({ ...base, htf: { ok: false }, cloud: true });
  assert.doesNotMatch(none.headline + ' ' + none.evidence, /Playbook|B and C/);
  const owner = hs.buildStatus(base);
  assert.match(owner.evidence, /Playbook B and Playbook C \(ADX\) can only fire BULLISH/, 'the owner app keeps its line');
  assert.match(src, /cloud: CLOUD_DESK, \/\/ X23 Paddle: the band describes the bias/);
  assert.match(src, /\(CLOUD_DESK \? ' \| A-grade pattern' : ' \| A-grade setup'\)/);
});

test('the no-AI rules check never implies that a trade call is on offer', () => {
  const { reply } = require('../no-ai-answers');
  assert.doesNotMatch(read('no-ai-answers.js'), /trade call itself needs AI/);
  assert.match(read('no-ai-answers.js'), /The decision on the trade is yours\./);
  assert.equal(typeof reply, 'function');
});
