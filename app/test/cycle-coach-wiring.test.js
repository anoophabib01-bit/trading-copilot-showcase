'use strict';
// ── cycle-coach-wiring.test.js (2026-09-23) ────────────────────────────────
// Pins the whole Cycle Coach chain END TO END at the source level, the same
// way jev-chat-wiring.test.js pins the battery: a broadcast with no listener
// reads exactly like a working feature, so every message type below must have
// a server emit, a ws-client case, and an app.js renderer. Items 2, 3, 5, 6, 7
// of the build plan, plus the two red lines that must never regress:
//   • the guard runs BEFORE any coach text is broadcast (item 7)
//   • no coach path can reach an order function (advisory-only)
//   • skipped-LOSER is reinforced, never punished (signal-verdict.test.js
//     already pins the label; this pins that the server treats it as clean).

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const ws = fs.readFileSync(path.join(APP, 'renderer', 'ws-client.js'), 'utf8');
const ui = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const rules = require('../rules.json');

// ── item 2: the verdict card reaches chat ───────────────────────────────────
test('server broadcasts signal-verdict with the card body (item 2)', () => {
  assert.ok(srv.includes("type: 'signal-verdict'"), 'the verdict broadcast is gone');
  // The card body rides the SAME message — no second hop to drop it in.
  const i = srv.indexOf("broadcast({ type: 'signal-verdict'");
  const block = srv.slice(i, i + 320);
  assert.ok(block.includes('cardDetail(v)'), 'the card body (cardDetail) is not carried');
});

test('ws-client has a case for signal-verdict (a broadcast with no listener is dead)', () => {
  assert.ok(ws.includes("case 'signal-verdict':"), 'no case: verdicts die in the socket');
});

test('app.js renders the verdict as a FOLDED card, skipped-WINNER opened', () => {
  assert.ok(ui.includes('function renderSignalVerdict('), 'renderSignalVerdict missing');
  const i = ui.indexOf('function renderSignalVerdict(');
  const block = ui.slice(i, i + 1200);
  assert.ok(block.includes('addFoldedSystemMessage('), 'the card must be folded, not a bare line');
  assert.ok(block.includes("=== 'skipped-WINNER'"), 'a skipped winner must open unfolded');
});

// ── item 3: skipped-winner AND taken-loser counts feed THE LOOP ─────────────
test('cycleVerdictStatsText counts skipped winners and taken losers from the archive', () => {
  assert.ok(srv.includes('function cycleVerdictStatsText()'), 'stats text missing');
  const i = srv.indexOf('function cycleVerdictStatsText()');
  const block = srv.slice(i, i + 2000);
  assert.ok(block.includes("'skipped-WINNER'"), 'skipped winners not counted');
  assert.ok(block.includes("'followed-plan-LOSS'"), 'taken losers not counted');
  assert.ok(block.includes('cycleReadJsonl(cycleVerdictsFile())'), 'must count from the verdict archive, not a variable');
});

test('THE LOOP receives the verdict stats (item 3)', () => {
  const i = srv.indexOf('async function runLoopAgent(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes('cycleVerdictStatsText()'), 'THE LOOP no longer sees the verdict counts');
});

// ── item 4: the Jev exit battery reaches chat ───────────────────────────────
test('server fires the typed exit battery and broadcasts it', () => {
  assert.ok(srv.includes("require('./exit-battery')"), 'exit-battery not required');
  assert.ok(srv.includes("type: 'exit-battery-read'"), 'the typed read broadcast is gone');
});

test('ws-client + app.js render the typed exit read', () => {
  assert.ok(ws.includes("case 'exit-battery-read':"), 'no ws case for the exit read');
  assert.ok(ui.includes('function renderExitBatteryRead('), 'renderExitBatteryRead missing');
});

// ── items 5 + 6: both coaches write and broadcast ───────────────────────────
// The per-trade coach is JEV-FIRST (Anoop: "make use of JEV in most of it ...
// instead of high token cost of deepseek"): cycleTradeCoachEmit composes the
// corrected path deterministically from the verdict + Jev's typed labels via
// coach-path.js — zero DeepSeek tokens per trade. The DeepSeek prose path
// survives behind rules.cycleCoaches.tradeCoachProse (OFF by default).
test('per-trade coach composes from typed labels and broadcasts cycle-coach (item 5)', () => {
  assert.ok(srv.includes('function cycleTradeCoachEmit('), 'the Jev-first trade coach is missing');
  const i = srv.indexOf('function cycleTradeCoachEmit(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes('cycleCoachPath.tradePath(v, labels'), 'the path must be composed from the typed labels');
  assert.ok(block.includes("coach: 'per-trade'"), 'per-trade coach no longer broadcasts');
  assert.ok(block.includes("'trade-coach.jsonl'"), 'per-trade archive lost');
  assert.ok(block.includes('tradeCoachProse'), 'the prose gate must be consulted');
});

test('the gated DeepSeek prose path still streams through the one provider', () => {
  assert.ok(srv.includes('async function cycleTradeCoachProse('), 'the prose coach is missing');
  const i = srv.indexOf('async function cycleTradeCoachProse(');
  const block = srv.slice(i, i + 2500);
  assert.ok(block.includes('groqAgent.stream'), 'prose must write through the one provider');
  assert.ok(block.includes("writer: 'deepseek-prose'"), 'the archive must separate prose from template');
});

test('per-day coach broadcasts and archives (item 6)', () => {
  assert.ok(srv.includes('async function cycleDayCoach('), 'day coach missing');
  const i = srv.indexOf('async function cycleDayCoach(');
  const block = srv.slice(i, i + 4000);
  assert.ok(block.includes("coach: 'per-day'"), 'per-day coach no longer broadcasts');
  assert.ok(block.includes("'day-coach.jsonl'"), 'per-day archive lost');
});

test('ws-client + app.js render both coaches', () => {
  assert.ok(ws.includes("case 'cycle-coach':"), 'no ws case for the coaches');
  assert.ok(ui.includes('function renderCycleCoach('), 'renderCycleCoach missing');
});

test('manual triggers exist for both coaches', () => {
  assert.ok(srv.includes("case 'coach-day-run':"), 'manual day-coach trigger lost');
  assert.ok(srv.includes("case 'coach-trade-run':"), 'manual verdict-sweep trigger lost');
});

test('schedulers: verdict sweep every 2 min, day coach once per day after 20:50 IST', () => {
  assert.ok(srv.includes('cycleVerdictTick().catch'), 'verdict sweep is not scheduled');
  const i = srv.indexOf('cycleVerdictTick().catch(function () {}); }, 120');
  assert.ok(i !== -1, 'the sweep must run on a 120s interval');
  const j = srv.indexOf('cycleDayCoach(' + String.fromCharCode(39) + 'scheduled' + String.fromCharCode(39) + ')');
  const sched = srv.slice(Math.max(0, j - 400), j + 40);
  assert.ok(sched.includes('>= 1250'), 'the day coach must wait until 20:50 IST (1250 minutes)');
});

// ── item 7: the advisory guard runs BEFORE broadcast, and archive keeps flags ─
test('the guard runs before EACH coach broadcast (item 7)', () => {
  const starts = [
    ['per-trade (template)', srv.indexOf('function cycleTradeCoachEmit(')],
    ['per-trade (prose)', srv.indexOf('async function cycleTradeCoachProse(')],
    ['per-day', srv.indexOf('async function cycleDayCoach(')],
  ];
  for (const [name, i] of starts) {
    assert.ok(i > 0, name + ': coach function missing');
    const block = srv.slice(i, i + 4600);
    const guardAt = block.indexOf('cycleCoachGuard.guard(');
    const broadcastAt = block.indexOf("type: 'cycle-coach'");
    assert.ok(guardAt !== -1, name + ': guard call lost');
    assert.ok(broadcastAt !== -1, name + ': broadcast lost');
    assert.ok(guardAt < broadcastAt, name + ': the guard must run BEFORE the coach text is broadcast');
    assert.ok(block.includes('cycleCoachGuard.clean('), name + ': flagged lines must be stripped');
  }
});

test('the guard announces itself and the archive keeps the flags', () => {
  assert.ok(srv.includes("type: 'cycle-coach-guard'"), 'guard announcement broadcast lost');
  assert.ok(srv.includes('flags: g.flags.map'), 'the archive must keep which pattern fired');
  assert.ok(ws.includes("case 'cycle-coach-guard':"), 'no ws case for the guard announcement');
  assert.ok(ui.includes('function renderCycleCoachGuard('), 'renderCycleCoachGuard missing');
});

// ── the advisory-only red line ──────────────────────────────────────────────
test('NO coach path may touch an order function', () => {
  const ti = srv.indexOf('async function cycleTradeCoach(');
  const di = srv.indexOf('async function cycleDayCoach(');
  const end = srv.indexOf('// The verdict sweep: reads resolved outcomes');
  const coachRegion = srv.slice(ti, Math.min(di + 5200, end));
  // Comments are allowed to NAME the only order path — that is how the red
  // line is documented. The ban is on CALLING it, so scan code lines only.
  const codeOnly = coachRegion.split('\n').filter(function (line) { return !/^\s*\/\//.test(line); }).join('\n');
  for (const fn of ['handleTradeConfirm', 'trading_place_market_order', 'placeMarketOrder', 'trading_place_order']) {
    assert.ok(!codeOnly.includes(fn), fn + ' appears inside a coach path — advisory-only is broken');
  }
});

test('skipped-LOSER and followed-plan-WIN do not pay for a coach card (reinforce, not punish)', () => {
  const i = srv.indexOf('function cycleTradeCoachEmit(');
  assert.ok(i > 0, 'cycleTradeCoachEmit missing');
  const block = srv.slice(i, i + 1200);
  assert.ok(block.includes("'followed-plan-WIN'"), 'followed-plan-WIN must be free of a coach card');
  assert.ok(block.includes("'skipped-LOSER'"), 'skipped-LOSER must be free of a coach card (a good skip is reinforced)');
});

test('the Jev exit read is gated to the three mistakes only (2026-09-25)', () => {
  const i = srv.indexOf('function cycleJevExitRead(');
  assert.ok(i > 0, 'cycleJevExitRead missing');
  const block = srv.slice(i, i + 1200);
  assert.ok(block.includes('cycleExitBattery.MISTAKE_VERDICTS.includes(v.verdict)'), 'the exit read must gate on the mistake set');
  assert.ok(block.includes('return false'), 'a clean verdict must skip the Jev call entirely (no spend, no chat line)');
});

test('the day coach is Jev-first: day battery labels compose the review', () => {
  const i = srv.indexOf('async function cycleDayCoach(');
  const block = srv.slice(i, i + 5200);
  assert.ok(block.includes('cycleExitBattery.dayQuestions()'), 'the day battery questions are not asked');
  assert.ok(block.includes('cycleCoachPath.dayReview(counts, labels'), 'the review must be composed from the typed labels');
  assert.ok(block.includes('dayCoachProse'), 'the prose gate must be consulted');
  assert.ok(block.includes("'jev-day-reads.jsonl'"), 'the day read archive is lost');
});

test('DeepSeek prose ships OFF for both coaches (the explicit cost instruction)', () => {
  const c = rules.cycleCoaches || {};
  assert.strictEqual(c.tradeCoachProse, false, 'tradeCoachProse must ship OFF — Jev is the per-trade coach');
  assert.strictEqual(c.dayCoachProse, false, 'dayCoachProse must ship OFF — Jev is the per-day coach');
});

test('the labels steer the corrected path (the read emits the coach, not the tick)', () => {
  const i = srv.indexOf('function cycleJevExitRead(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes('cycleTradeCoachEmit(v, labels)'), 'labels must steer the path');
  assert.ok(block.includes('return true'), 'the dispatched flag must be returned');
  // And the tick dedupes: it only emits the unlabeled path when NO read ran.
  const t = srv.indexOf('async function cycleVerdictTick(');
  const tick = srv.slice(t, t + 2600);
  assert.ok(tick.includes('if (!cycleJevExitRead(v)) cycleTradeCoachEmit(v, {})'), 'the tick must not double-emit');
});

test('D signals are scoreable end to end (arming event + geometry feed)', () => {
  const so = require('../signal-outcome');
  assert.strictEqual(so.isArmingEvent('d-ema-fire'), true, 'D must arm the outcome resolver');
  assert.ok(srv.includes('geometryFor(s, rules)'), 'the resolver must feed stop/target geometry');
  // The verdict engine needs a resolved hit — geometry is what produces one.
  assert.ok(srv.includes('if (!r || !r.resolved || !r.hit) continue'), 'the sweep must skip unresolved rows');
});

test('rules.json carries the cycleCoaches switches', () => {
  const c = rules.cycleCoaches || {};
  assert.strictEqual(c.tradeCoach, true, 'tradeCoach must ship ON');
  assert.strictEqual(c.dayCoach, true, 'dayCoach must ship ON');
  assert.strictEqual(c.jevOnExits, true, 'jevOnExits must ship ON');
});
