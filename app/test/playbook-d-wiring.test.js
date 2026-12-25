'use strict';
// ── playbook-d-wiring.test.js — Playbook D is WIRED, and cannot trade (2026-09-22)
// The detector's own test file proves detectEmaCrossFromBars decides correctly.
// This file proves three different things that a passing detector test would not
// catch, each of which has bitten this repo before:
//
//   1. DEAD CODE. A detector nothing calls reads exactly like a working feature.
//   2. A SECOND, UNTESTED GATE. htfGate() LEDGERS a reject row and broadcasts to
//      chat when it blocks, so calling it for a playbook that does not answer to
//      it fabricates rejections that never happened.
//   3. AN ACCIDENTAL ORDER PATH. D is the first playbook added since the
//      autonomy gate, the registry and the shadow recorder all learned to
//      execute. Whether it may trade is decided by the registry, and that is
//      asserted here rather than assumed.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const rawRules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
const detectors = require('../detectors');
const registry = require('../playbook-registry');
const spec = require('../playbook-spec');

// An empty registry config, so the assertions are about SHIPPED defaults and not
// about whatever switches Anoop has flipped in his live rules.json today.
const RULES = { sizeCap: 4, playbookRegistry: {}, playbooks: { stopBufferPoints: 3, targetR: 2 } };

function monitorBody() {
  const start = src.indexOf('async function dCheckOnce(');
  assert.ok(start > 0, 'dCheckOnce is gone — Playbook D would be dead code');
  const end = src.indexOf('function stopEmaCrossMonitor(', start);
  assert.ok(end > start, 'could not find the end of the D monitor');
  return src.slice(start, end);
}

// Strip line comments before asserting something is ABSENT. The D monitor's own
// comments quote the call it deliberately does not make, so a naive "does not
// contain" fails on the explanation instead of on real code — which is exactly
// what happened the first time this file ran.
function codeOnly(text) {
  return text.split('\n').map(function (l) {
    const i = l.indexOf('//');
    return i === -1 ? l : l.slice(0, i);
  }).join('\n');
}

test('the detector is exported and callable', () => {
  assert.strictEqual(typeof detectors.detectEmaCrossFromBars, 'function');
  assert.strictEqual(typeof detectors.emaSeries, 'function');
});

test('the monitor exists and is STARTED — a detector nothing calls is dead code', () => {
  assert.ok(src.includes('function startEmaCrossMonitor()'), 'startEmaCrossMonitor is missing');
  const arm = src.indexOf('function armMonitorsStaggered()');
  assert.ok(arm > 0);
  const block = src.slice(arm, arm + 3000);
  assert.ok(block.includes('startEmaCrossMonitor();'), 'the monitor is never started');
});

test('the monitor reads the 15m bars through getFullBars, not a second CDP path', () => {
  const body = monitorBody();
  assert.ok(body.includes('getFullBars(tfCode, D_FETCH_BARS)'), 'must reuse the cache-backed, chart-lock-safe reader');
  assert.ok(!body.includes('batch_run'), 'batch_run is banned repo-wide — it never restores chart state');
});

test('the monitor calls the DETECTOR, and dedupes by closed-bar time', () => {
  const body = monitorBody();
  assert.ok(body.includes('detectors.detectEmaCrossFromBars('), 'the monitor must call the real detector');
  assert.ok(body.includes('dLastFiredBarTime === sig.barTime'), 'without this a cross is re-recorded every tick for 15 minutes');
});

test('it does NOT call htfGate() — that would fabricate htf-reject rows for D', () => {
  const body = monitorBody();
  assert.ok(!codeOnly(body).includes('htfGate('),
    'htfGate ledgers and broadcasts a rejection; D records the read as evidence instead of answering to it');
  assert.ok(body.includes('htfAlignment.checkSetup('), 'the bias must still be read as evidence');
});

test('the higher-timeframe read is recorded on the row, never used as a veto', () => {
  const body = monitorBody();
  assert.ok(body.includes('htfConfirmation:'), 'the row must carry the HTF state so it can be judged forward');
  assert.ok(!/\.allowed\s*\)/.test(body) || !body.includes('htf.allowed)'), 'htf.allowed must not short-circuit the signal');
});

test('the monitor can never place an order itself', () => {
  const body = monitorBody();
  for (const banned of ['placeMarketOrder', 'mcpBridge.callTool', 'handleTradeConfirm']) {
    assert.ok(!body.includes(banned), 'the recorder must not reach ' + banned);
  }
  assert.ok(body.includes('armSetup('), 'it hands the setup to the normal, gated path');
});

// ── the registry: D records, and cannot trade ──────────────────────────────
test('D is a KNOWN playbook, not an unknown rules.json key', () => {
  const reg = registry.resolveRegistry(RULES);
  assert.ok(reg.D, 'D must resolve');
  assert.strictEqual(reg.D.unknown, false, 'an unknown playbook is refused execution AND labelled as having no detector');
  assert.strictEqual(reg.D.kind, 'setup');
});

test('D ships ON for recording — a playbook that is never measured can never be judged', () => {
  assert.strictEqual(registry.resolveRegistry(RULES).D.enabled, true);
});

test('D IS recording-only, and the registry says so in words', () => {
  const reg = registry.resolveRegistry(RULES);
  assert.strictEqual(reg.D.shadowOnly, true);
  const v = registry.canExecute(RULES, 'D', 'live', null);
  assert.strictEqual(v.allowed, false, 'D must not be placeable even in CONTROL');
  assert.match(v.reason, /recording-only/);
});

test('the shipped rules.json agrees: enabled, LIVE at 2 contracts (Anoop approved 2026-09-23)', () => {
  const cfg = rawRules.playbookD;
  assert.ok(cfg, 'rules.json has no playbookD block');
  assert.strictEqual(cfg.enabled, true);
  // FLIPPED TO LIVE 2026-09-23 — Anoop approved the flip himself after being
  // shown the full record (45 signals/15 days, PF 2.66 overall, 1.19 vs 5.88
  // across the halves, zero forward signals). This pin exists so the flip is
  // never an accident: a live size without the waiver named in the comment, or
  // vice versa, fails here.
  assert.strictEqual(cfg.shadowOnly, false);
  assert.strictEqual(cfg.liveSize, 2);
  assert.strictEqual(cfg.tfCode, '15', 'the rule is a 15m rule');
  assert.strictEqual(cfg.fastEma, 9);
  assert.strictEqual(cfg.slowEma, 15);
});

test('the shipped rules.json still names the instability AND the flip', () => {
  const note = String(rawRules._playbookD_comment || '');
  assert.ok(note.includes('1.19') && note.includes('5.88'),
    'the instability that justified the original shadow-only must stay stated where a future reader will find it');
  assert.ok(note.toLowerCase().includes('flipped to live'),
    'the comment must name when and how D was flipped, so the decision stays visible');
});

// ── the plan: 1:2, both sides, stop beyond the cross bar ───────────────────
test('the spec describes D as a two-sided 15m setup', () => {
  const pb = spec.getPlaybook('D');
  assert.ok(pb, 'D must exist in playbook-spec');
  assert.strictEqual(pb.entryTf, '15');
  assert.strictEqual(pb.longOnly, false, 'Anoop specified both sides');
  assert.strictEqual(pb.requiresFill, false);
});

test('planEntry gives 1:2 with the stop beyond the cross bar, both directions', () => {
  const bar = { open: 30000, high: 30020, low: 29980, close: 30010 };
  const long = spec.planEntry('D', { direction: 'BULLISH', bar }, RULES);
  assert.strictEqual(long.plannable, true);
  assert.strictEqual(long.entry, 30010);
  assert.strictEqual(long.stop, 29977, 'low minus the 3pt buffer');
  assert.strictEqual(long.riskPoints, 33);
  assert.strictEqual(long.target, 30010 + 66, '2R');
  assert.strictEqual(long.targetR, 2);

  // R is NOT the same on both sides of the same bar, and that is the rule
  // working rather than a bug: the stop sits beyond the bar's own extreme, so a
  // bar whose low is 30pt below the close and whose high is 10pt above it risks
  // 33 long and 13 short. A test that assumed symmetry would have been asserting
  // geometry this playbook does not use.
  const short = spec.planEntry('D', { direction: 'BEARISH', bar }, RULES);
  assert.strictEqual(short.stop, 30023, 'high plus the buffer');
  assert.strictEqual(short.riskPoints, 13);
  assert.strictEqual(short.target, 30010 - 26, '2R of the SHORT side risk');
});

test("D's stop source is not labelled with another playbook's geometry", () => {
  const p = spec.planEntry('D', { direction: 'BULLISH', bar: { open: 1, high: 2, low: 0, close: 1.5 } }, RULES);
  assert.strictEqual(p.stopSource, 'cross-bar-extreme',
    'a D row labelled engulf-bar-extreme describes a candle D does not use');
});

test('a plan is REFUSED rather than invented when the bar is unusable', () => {
  assert.strictEqual(spec.planEntry('D', { direction: 'BULLISH', bar: { close: null, high: 2, low: 0 } }, RULES).plannable, false);
  assert.strictEqual(spec.planEntry('D', { direction: '', bar: { close: 1, high: 2, low: 0 } }, RULES).plannable, false);
});
