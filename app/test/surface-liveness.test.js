// surface-liveness.test.js — the liveness contract, and the registry that
// refuses a surface which will not say how it could be caught failing.
//
// These tests are written against the 2026-09-30 loss. Each one names the
// specific wrong answer it exists to prevent, because the thing that failed that
// day was not a missing check — it was a green chip that nobody could prove
// wrong.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../core/surface-liveness');

const NOW = 1_700_000_000_000;

// ── 1. the inversion: success, not failure ────────────────────────────────

test('THE CORE RULE: no recent success is STALE even with zero failures', () => {
  // The 2026-09-30 shape exactly: nothing failed, because nothing happened.
  const live = L.assess({ nowMs: NOW, lastOkAt: NOW - 60_000, staleAfterMs: 20_000, consecutiveFailures: 0 });
  assert.strictEqual(live.stale, true, 'a 60s-old read against a 20s bound must be stale');
  assert.strictEqual(live.ok, false);
  assert.strictEqual(live.blind, false, 'blind is about failed reads; this one simply stopped');
});

test('a fresh success inside the bound is ok', () => {
  const live = L.assess({ nowMs: NOW, lastOkAt: NOW - 3_000, staleAfterMs: 20_000 });
  assert.strictEqual(live.ok, true);
  assert.strictEqual(live.stale, false);
  assert.strictEqual(live.ageMs, 3_000);
});

test('never having succeeded is STALE, not "no data yet"', () => {
  const live = L.assess({ nowMs: NOW, lastOkAt: 0, staleAfterMs: 20_000 });
  assert.strictEqual(live.neverOk, true);
  assert.strictEqual(live.stale, true,
    'a guard that has never seen the account has never been in a position to protect it');
});

test('BLIND outranks STALE — it is the more specific, more actionable statement', () => {
  const live = L.assess({
    nowMs: NOW, lastOkAt: NOW - 600_000, staleAfterMs: 20_000,
    consecutiveFailures: 5, failuresAlarmAt: 3,
  });
  assert.strictEqual(live.blind, true);
  assert.strictEqual(live.stale, false, 'stale must not also fire — one failure, one name');
});

test('a failure count below the alarm threshold is not blind (one flaky read is not an alarm)', () => {
  const live = L.assess({
    nowMs: NOW, lastOkAt: NOW - 3_000, staleAfterMs: 20_000,
    consecutiveFailures: 2, failuresAlarmAt: 3,
  });
  assert.strictEqual(live.blind, false);
  assert.strictEqual(live.ok, true, 'alarming on a single hiccup trains him to ignore the alarm');
});

test('assess() owns no clock and refuses to guess one', () => {
  assert.throws(() => L.assess({ lastOkAt: NOW, staleAfterMs: 1000 }), /needs nowMs/);
  assert.throws(() => L.assess({ nowMs: NOW, lastOkAt: NOW }), /staleAfterMs/);
});

// ── 2. the mode ladder ────────────────────────────────────────────────────

test('cannot-see always outranks whatever the guard did earlier', () => {
  const blind = { blind: true, stale: false };
  const stale = { blind: false, stale: true };
  assert.strictEqual(L.guardMode({ armed: true, live: blind, canAct: true, extra: 'failed' }), 'blind');
  assert.strictEqual(L.guardMode({ armed: true, live: stale, canAct: true, extra: 'failed' }), 'stale');
  assert.strictEqual(L.guardMode({ armed: false, live: { blind: false, stale: false } }), 'off');
});

test('alarm-only is a real protection and is never reported as off', () => {
  const ok = { blind: false, stale: false };
  assert.strictEqual(L.guardMode({ armed: true, live: ok, canAct: false }), 'alarm-only');
  assert.strictEqual(L.guardMode({ armed: true, live: ok, canAct: true }), 'armed');
});

// ── 3. the declaration — the part that was missing on 2026-09-30 ──────────

const GOOD = {
  id: 'x', label: 'X', what: 'a thing', evidence: 'a tick that completed',
  protects: 'the cap', cadenceMs: 5_000, staleAfterMs: 20_000,
};

test('a surface CANNOT be declared without saying what evidence proves it alive', () => {
  for (const field of L.REQUIRED) {
    const spec = Object.assign({}, GOOD);
    delete spec[field];
    assert.throws(() => L.declare(spec), new RegExp(field),
      'declaring "' + field + '" must be mandatory — an undeclared surface is one that '
      + 'cannot be caught failing, which is the whole 2026-09-30 failure');
  }
});

test('a staleness bound at or below the surface cadence is refused', () => {
  assert.throws(
    () => L.declare(Object.assign({}, GOOD, { staleAfterMs: 5_000 })),
    /cries wolf/,
    'alarming on a surface own normal rhythm is worse than no alarm'
  );
});

test('duplicate surface ids are refused rather than silently shadowing', () => {
  assert.throws(() => L.buildRegistry([GOOD, GOOD]), /duplicate surface id/);
});

// ── 4. the one call ───────────────────────────────────────────────────────

const REG = L.buildRegistry([
  Object.assign({}, GOOD, { id: 'guard', label: 'Guard', failuresAlarmAt: 3 }),
  Object.assign({}, GOOD, { id: 'feed', label: 'Feed' }),
  Object.assign({}, GOOD, { id: 'insight', label: 'Insight', critical: false }),
]);

test('all up means all up, and says so', () => {
  const r = REG.assessAll({
    guard: { lastOkAt: NOW - 1_000 },
    feed: { lastOkAt: NOW - 1_000 },
    insight: { lastOkAt: NOW - 1_000 },
  }, NOW);
  assert.strictEqual(r.allUp, true);
  assert.deepStrictEqual(r.down, []);
  assert.match(r.headline, /All 3 live surfaces/);
});

test('A MISSING READING IS UNKNOWN, NEVER UP', () => {
  // The single most important assertion in this file. An app that reports the
  // surfaces it can see as "everything" is the green chip of 2026-09-30.
  const r = REG.assessAll({ guard: { lastOkAt: NOW - 1_000 }, feed: { lastOkAt: NOW - 1_000 } }, NOW);
  assert.deepStrictEqual(r.unknown, ['insight']);
  assert.ok(!r.up.includes('insight'));
  assert.strictEqual(r.allUp, false, 'allUp must be false while any surface is unverifiable');
  assert.match(r.headline, /unverifiable/);
});

test('a down surface names what is unprotected, not just that it is down', () => {
  const r = REG.assessAll({
    guard: { lastOkAt: NOW - 600_000 },
    feed: { lastOkAt: NOW - 1_000 },
    insight: { lastOkAt: NOW - 1_000 },
  }, NOW);
  assert.deepStrictEqual(r.down, ['guard']);
  const row = r.surfaces.find((s) => s.id === 'guard');
  assert.strictEqual(row.state, 'stale');
  assert.match(row.why, /the cap/, 'the row must say what goes unenforced — that is what makes it a decision');
  assert.match(row.why, /stopped/);
});

test('switched OFF is reported, but never as a fault', () => {
  const r = REG.assessAll({
    guard: { armed: false, detail: 'disabled in rules.json' },
    feed: { lastOkAt: NOW - 1_000 },
    insight: { lastOkAt: NOW - 1_000 },
  }, NOW);
  assert.deepStrictEqual(r.off, ['guard']);
  assert.deepStrictEqual(r.down, [], 'his own decision is not a failure');
  assert.deepStrictEqual(r.criticalDown, [], 'an app that calls his decisions faults is one he stops listening to');
  assert.strictEqual(r.allUp, false);
});

test('criticalDown separates money at risk from insight lost', () => {
  const r = REG.assessAll({
    guard: { lastOkAt: NOW - 1_000 },
    feed: { lastOkAt: NOW - 1_000 },
    insight: { lastOkAt: NOW - 600_000 },
  }, NOW);
  assert.deepStrictEqual(r.down, ['insight']);
  assert.deepStrictEqual(r.criticalDown, [], 'a non-critical surface going down must not read as unprotected money');
});

// ── 5. the wiring in server.js ────────────────────────────────────────────
// Source-asserting, in the style the rest of this suite already uses: the point
// of P4 is that there is exactly ONE liveness rule, and a second copy
// reappearing in server.js would undo it silently.

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('server.js composes the shared module rather than re-deriving staleness', () => {
  assert.match(SRC, /require\('\.\/core\/surface-liveness'\)/);
  const a = SRC.indexOf('function positionReadLiveness() {');
  const b = SRC.indexOf('const guardMode = surfaceLiveness.guardMode;');
  assert.ok(a > 0 && b > a, 'positionReadLiveness and the shared guardMode must both still be wired');
  const body = SRC.slice(a, b);
  assert.match(body, /surfaceLiveness\.assess\(/, 'the liveness rule must come from the module');
  assert.doesNotMatch(body, /blindReads >= OVERSIZE_BLIND_READS_ALARM/,
    'a second local copy of the blind rule is how the chip and the Protocols tab came to disagree');
});

// The real declaration list, lifted out of server.js and built here with the
// timing constants injected. This is where the fail-fast lives: the registry is
// built lazily in the server (see its header — a top-level build read two consts
// declared 350 lines below it and left the process alive with no http listener),
// so a malformed row would otherwise surface on the first report rather than at
// boot. Building it here means a bad declaration is a red test.
function realSpecs() {
  const a = SRC.indexOf('function liveSurfaceSpecs() {');
  const b = SRC.indexOf('function liveSurfaceReadings()');
  assert.ok(a > 0 && b > a, 'could not bound liveSurfaceSpecs() in server.js');
  const names = ['TV_POSITION_WATCH_MS', 'OVERSIZE_STALE_READ_MS', 'OVERSIZE_BLIND_READS_ALARM',
    'TV_BROKER_POLL_MS', 'PANEL_WATCHDOG_MS'];
  const make = new Function(...names, SRC.slice(a, b) + '\nreturn liveSurfaceSpecs();');
  return make(5000, 20000, 3, 10000, 60000);
}

test('the REAL declarations all build — every row says how it could be caught failing', () => {
  const specs = realSpecs();
  const reg = L.buildRegistry(specs);   // throws if any row is underspecified

  // ── REVISED 2026-10-02 (J7 of JEV_GAP_PLAN.md) ────────────────────────────
  // This asserted `specs.length === 4` and the exact id list. The intent was right —
  // make a reader notice the registry growing — but the invariant was wrong: this
  // list is meant to grow, and an exact count turns every legitimate addition into
  // a failing test that says nothing about whether the new row is any good.
  //
  // What actually matters is kept and tightened: the four ENFORCEMENT surfaces must
  // still be present (losing one silently is the 2026-09-30 failure), every row
  // must declare its evidence and bound (buildRegistry throws otherwise, which is
  // the real guard), and no row may alarm on its own cadence.
  for (const id of ['position-read', 'broker-account-poll', 'tv-cdp-bridge', 'broker-panel-watchdog']) {
    assert.ok(reg.ids.includes(id), 'the ' + id + ' enforcement surface must stay declared');
  }
  assert.ok(reg.ids.length >= 4, 'the enforcement surfaces are the floor, not the ceiling');

  for (const d of reg.all) {
    assert.ok(d.staleAfterMs > d.cadenceMs, d.id + ' must not alarm on its own cadence');
    assert.ok(d.protects.length > 10, d.id + ' must name what goes unprotected, not just that it is down');
  }

  // J7 added two ADVISORY surfaces. They must say plainly that nothing enforces on
  // them: a stale advisory rendering beside a blind guard as though the two carry
  // the same weight is its own kind of dishonesty.
  for (const id of ['jev-battery', 'jev-exit-reads']) {
    const d = reg.all.find((x) => x.id === id);
    assert.ok(d, id + ' must be declared — these are the surfaces that stopped producing unnoticed');
    assert.match(d.protects, /^nothing —/,
      id + ' is advisory and must say so, so it is never read as a protection');
    assert.match(d.evidence, /returned typed/,
      id + ' must prove itself with a SUCCESSFUL answer, not a configured switch — the whole '
      + 'lesson of 2026-09-30 is that "enabled" says nothing about whether anything landed');
  }
});

test('the registry is built lazily, so declaration order cannot kill the boot again', () => {
  assert.match(SRC, /let _liveSurfaces = null;/);
  assert.match(SRC, /_liveSurfaces = surfaceLiveness\.buildRegistry\(liveSurfaceSpecs\(\)\)/);
  assert.doesNotMatch(SRC, /^const LIVE_SURFACES = surfaceLiveness\.buildRegistry/m,
    'a top-level build reads OVERSIZE_STALE_READ_MS before it is initialized — node throws during '
    + 'Module._compile, the crash guard keeps the process alive, and the server listens on nothing. '
    + 'node --check and this whole suite pass regardless, so only an actual boot catches it.');
});

test('every declared live surface has a reading wired to real state', () => {
  // A declaration with no reading is reported as unknown — honest, but useless.
  // This asserts the two lists match, so adding a surface to the registry
  // without plumbing its evidence is a red test rather than a permanently grey row.
  const declared = realSpecs().map((d) => d.id);
  const readings = SRC.slice(SRC.indexOf('function liveSurfaceReadings()'), SRC.indexOf('function liveSurfaceReport()'));
  const unwired = declared.filter((id) => !readings.includes("'" + id + "'"));
  assert.deepStrictEqual(unwired, [],
    'declared but unread surfaces would report as unknown forever: ' + unwired.join(', '));
});

test('the one call is reachable from the UI and from the health report', () => {
  assert.match(SRC, /case 'live-surfaces-get':/, 'the UI must be able to ask the question');
  assert.match(SRC, /obs\.liveSurfaces = liveSurfaceReport\(\)/, 'the health report must read the same answer');
  // The timer-handle check is kept deliberately. Two answers that can disagree
  // are more informative than one that cannot.
  assert.match(SRC, /alive: !!panelWatchdogTimer/);
});

test('the bridge records WHEN the heartbeat last proved CDP reachable', () => {
  const bridge = fs.readFileSync(path.join(__dirname, '..', 'mcp-bridge.js'), 'utf8');
  assert.match(bridge, /this\.lastHealthOkAt = Date\.now\(\);/,
    'tvConnected is sticky across a failed probe by design, so the boolean alone cannot '
    + 'distinguish a live link from one that stopped being verified');
});
