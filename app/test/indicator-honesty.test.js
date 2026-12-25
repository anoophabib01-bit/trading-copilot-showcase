'use strict';
// ── THE SWEEP: INDICATORS THAT SAID "ON" FROM A CONFIG FLAG ────────────────
// (2026-09-30, after the size guard sat green through a -$1,298 afternoon.)
//
// Anoop, that day: "make sure everything in UI that is shown should work with
// all the function of the app. UI is not just for making the user happy i want
// all the UI to actually work."
//
// The generalisable defect behind 2026-09-30 is not "the oversize guard had a
// bug". It is that a badge was derived from WHETHER A PROTECTION WAS SWITCHED
// ON rather than from EVIDENCE IT WAS WORKING. A sweep of the remaining live
// indicators found the same shape in the chart watchers:
//
//   1. The four *-monitor-status messages carry `running`, which is set when a
//      monitor's INTERVAL IS CREATED — never when a check completes. The
//      per-watcher toggle rows and the PO3 button were painted from it, so they
//      said "Watching — checks every 60s" for a watcher that had never read the
//      chart. The Chart Watchers panel two inches below DID measure completed
//      checks and could simultaneously say STALE. Two surfaces, two truths,
//      and the cheerful one was attached to the switch.
//
//   2. buildWatchersStatus() itself had one optimistic branch:
//          else if (mon.running) health = 'healthy';
//      A watcher running with NO completed check reported GREEN. That is the
//      precise doctrine violation watcher-liveness.js's own header warns about:
//      "a missing timestamp is ABSENCE OF EVIDENCE, and in this repo absence of
//      evidence is never allowed to read as the dangerous case."
//
//   3. The renderer repeated it: `r.health || (r.running ? 'healthy' : ...)`,
//      so a status message with no health field made every running watcher
//      green — the CLIENT inventing health from a config flag.
//
// These tests pin the fixes. Checked and found already correct (no test needed
// here, recorded so a later sweep need not redo the work): the autonomy badge
// (evidence-based, reports blockers), the live-feed self-test line, and
// buildWatchersStatus's age-based healthy/amber/red ladder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const UI = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');

// ── 1. the server must not call "never checked" healthy ───────────────────

test('a running watcher with NO completed check is not reported healthy', () => {
  const i = SRC.indexOf('function buildWatchersStatus()');
  assert.ok(i > 0);
  const body = SRC.slice(i, i + 3200);
  assert.ok(!/else if \(mon\.running\) health = 'healthy';/.test(body),
    'running is not working — the interval existing is not a completed check');
  assert.match(body, /else if \(mon\.running\) health = mon\.livenessRed \? 'red' : \(mon\.restartAttempted \? 'amber' : 'starting'\);/,
    "it must report 'starting', and escalate as the liveness watch marks it");
});

test('the age-based ladder that was already right is still right', () => {
  // Guard against a careless edit to the branch above taking the real
  // measurement with it.
  const i = SRC.indexOf('function buildWatchersStatus()');
  const body = SRC.slice(i, i + 3200);
  assert.match(body, /age > 3 \* e\.intervalMs/, 'the restart threshold');
  assert.match(body, /health = mon\.restartAttempted \? 'red' : 'amber'/);
  assert.match(body, /else health = 'healthy';/, 'a fresh completed check is genuinely healthy');
});

// ── 2. the renderer must not invent health either ─────────────────────────

test('the panel does not turn a missing health into green', () => {
  const i = UI.indexOf('function renderChartWatchers(');
  assert.ok(i > 0);
  const body = UI.slice(i, i + 3500);
  assert.ok(!/r\.health \|\| \(r\.running \? 'healthy' : 'stopped'\)/.test(body),
    'the client must never derive health from the running flag');
  assert.match(body, /r\.health \|\| \(r\.running \? 'unknown' : 'stopped'\)/,
    'an absent health is unknown, and must say so');
  assert.match(body, /state unknown/, 'and it must be spelled out in words, not left blank');
});

test("the panel renders 'starting' as a real, non-green state", () => {
  const i = UI.indexOf('function renderChartWatchers(');
  const body = UI.slice(i, i + 3500);
  assert.match(body, /starting: '🟡'/, "starting must not share the green dot");
  assert.match(body, /starting: 'starting — no completed check yet'/);
});

// ── 3. one health, every watcher surface ──────────────────────────────────

test('the toggle rows are driven by the same health as the panel', () => {
  assert.match(UI, /function syncWatcherRowsFromHealth\(rows\)/,
    'there must be one mapping from server health onto the per-watcher rows');
  const i = UI.indexOf('function renderChartWatchers(');
  const body = UI.slice(i, i + 4000);
  assert.match(body, /syncWatcherRowsFromHealth\(rows\)/,
    'and it must be called where the authoritative snapshot arrives');
});

test("only a completed check may promote a row to 'watching'", () => {
  const i = UI.indexOf('function syncWatcherRowsFromHealth(');
  const body = UI.slice(i, i + 2600);
  assert.match(body, /healthy: 'watching'/);
  assert.match(body, /starting: 'starting'/,
    "running-without-a-check must NOT map to watching — that is the whole bug");
  assert.match(body, /amber: 'stale'/);
  assert.match(body, /red: 'dead'/);
});

test('the monitor-status messages can no longer claim "watching"', () => {
  // They are proof the interval exists, nothing more.
  for (const fn of ['updateEngulfStatus', 'updateFVGStatus', 'updateSFPStatus']) {
    assert.ok(!new RegExp(fn + "\\(tf, running \\? 'watching' : 'off'\\)").test(UI),
      fn + ' must not paint "watching" from the running flag');
    assert.match(UI, new RegExp(fn + "\\(tf, running \\? 'starting' : 'off'\\)"),
      fn + ' may only report that the interval was created');
  }
});

test('the PO3 button does not light up from the running flag', () => {
  const i = UI.indexOf('window.api.onPo3MonitorStatus(');
  assert.ok(i > 0);
  const body = UI.slice(i, i + 1200);
  assert.ok(!/btn\.classList\.toggle\('active', on\)/.test(body),
    'the interval existing must not turn the button on');
  assert.match(body, /P3 Monitor starting…/);
});

test('every watcher row has stale and dead rungs to fall to', () => {
  // Without these the health mapping would silently fall through to its map's
  // default, which is 'off' — indistinguishable from him having switched it off.
  const staleRungs = UI.match(/stale:\s*\{ text: 'STALE — no recent check, restart attempted'/g) || [];
  const deadRungs = UI.match(/dead:\s*\{ text: 'DEAD — restart failed, NOT watching'/g) || [];
  assert.strictEqual(staleRungs.length, 3, 'engulf, FVG and SFP rows each need one');
  assert.strictEqual(deadRungs.length, 3);
});

test('a TradingView disconnect clears the toggle rows too', () => {
  // Leaving them on their last value is how "Watching — checks every 60s"
  // survives a disconnect and keeps reporting a dead watcher as live.
  const i = UI.indexOf('function renderChartWatchers(');
  const body = UI.slice(i, i + 2000);
  const early = body.indexOf('if (!d.tvConnected) {');
  assert.ok(early >= 0);
  const clause = body.slice(early, early + 900);
  assert.match(clause, /syncWatcherRowsFromHealth\(/,
    'the early return must clear the rows before it returns');
  assert.match(clause, /health: 'tv-offline'/);
});

test('a row showing a live detection is not overwritten by a heartbeat', () => {
  // The detection is the more important thing on screen and it clears itself.
  const i = UI.indexOf('function syncWatcherRowsFromHealth(');
  const body = UI.slice(i, i + 2600);
  assert.match(body, /signal\|CONFIRMED\|DETECTED/i);
});
