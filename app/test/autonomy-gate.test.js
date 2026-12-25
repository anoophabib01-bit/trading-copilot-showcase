'use strict';
// Tests for autonomy-gate.js — the ASSIST toggle.
//
// Written 2026-08-26 for a four-rung ladder with a hard evidence bar in front
// of CONTROL. Rewritten 2026-10-01 when Anoop collapsed the modes: "instead of
// confusing in 4 modes lets merge all the modes into just one as ASSIST."
//
// The bar was not lowered — its SUBJECT was removed. CONTROL no longer exists,
// so nothing can place an order unattended and there is nothing left for an
// evidence bar to guard. What survives, and is what these tests pin, is the
// one check that still stands between a request and real orders: only a HUMAN
// may arm ASSIST.
const test = require('node:test');
const assert = require('node:assert');
const { evaluate, badge, normaliseMode, isHumanArmer, MODES } = require('../autonomy-gate.js');

const ARMED = { mode: 'assist', armedBy: 'anoop', armedAt: '2026-10-01T13:21:10.062Z' };

// ── the two states ─────────────────────────────────────────────────────────

test('OFF is the default and means the human trades', () => {
  const r = evaluate({ mode: 'off' });
  assert.equal(r.allowed, true);
  assert.equal(r.effectiveMode, 'off');
  assert.deepEqual(r.blockers, []);
  assert.match(r.summary, /advises only/i);
});

test('a missing or junk state reads as OFF, not as something permissive', () => {
  for (const st of [undefined, null, {}, { mode: '' }, { mode: 'nonsense' }]) {
    const r = evaluate(st);
    assert.equal(r.effectiveMode, 'off', `${JSON.stringify(st)} must be off`);
  }
});

test('ASSIST is granted to a human armer, with no track record required', () => {
  // Deliberately NOT gated on evidence, and that reasoning survives the merge:
  // ASSIST is where the record of REAL execution starts existing (do entries
  // fill, does the stop land where planned, does slippage eat the edge), so
  // requiring that record up front would make the mode permanently unreachable
  // for a circular reason. What bounds it is the human, not a statistic.
  const r = evaluate(ARMED);
  assert.equal(r.allowed, true);
  assert.equal(r.effectiveMode, 'assist');
  assert.deepEqual(r.blockers, []);
});

test('ASSIST says who places the order, unambiguously', () => {
  // The single most important sentence this module emits.
  const r = evaluate(ARMED);
  assert.match(r.summary, /nothing is placed until you approve it/i);
  assert.match(badge(r).text, /you approve every trade/i);
});

// ── the one check that survived the merge ──────────────────────────────────

test('no code path may arm ASSIST on a human behalf', () => {
  // Caught in the first end-to-end test of the toggle on 2026-08-26: a scripted
  // WebSocket message set armedBy to a session id, which passed a plain
  // truthiness check and would have satisfied human confirmation for a human
  // who never touched anything.
  const r = evaluate({ mode: 'assist', armedBy: 'ws-session-4f2a9c' });
  assert.equal(r.allowed, false);
  assert.equal(r.blockers.length, 1);
  assert.match(r.blockers[0], /not a human identity/);
});

test('a refusal falls back to OFF — the only state that also places nothing', () => {
  // Before the merge this fell back to SHADOW, which recorded without placing.
  // With no SHADOW rung left, OFF is the only remaining state that places
  // nothing. Falling back to "ASSIST minus the armer check" would be the one
  // failure here that could cost money.
  const r = evaluate({ mode: 'assist', armedBy: 'cron' });
  assert.equal(r.effectiveMode, 'off');
  assert.equal(r.allowed, false);
  assert.match(badge(r).text, /YOU ARE TRADING/);
});

test('an absent armer is refused, and says what is missing', () => {
  for (const st of [{ mode: 'assist' }, { mode: 'assist', armedBy: '' }, { mode: 'assist', armedBy: '   ' }]) {
    const r = evaluate(st);
    assert.equal(r.allowed, false, `${JSON.stringify(st)} must be refused`);
    assert.match(r.blockers[0], /no human confirmation recorded|not a human identity/);
  }
});

test('isHumanArmer is an allow-list, so unknown callers never inherit the privilege', () => {
  // Deliberately an allow-list rather than a deny-list: a new automated caller
  // must be added on purpose to gain the privilege, instead of inheriting it by
  // happening not to match a blocked pattern.
  assert.equal(isHumanArmer('anoop'), true);
  for (const who of ['claude', 'system', 'cron', 'service', 'ws-1', 'localhost',
                     'admin', 'root', null, undefined, '', 0, {}, []]) {
    assert.equal(isHumanArmer(who), false, `${JSON.stringify(who)} is not a human armer`);
  }
});

test('the real human identity arms it, case- and whitespace-insensitively', () => {
  for (const who of ['anoop', 'Anoop', 'ANOOP', '  anoop  ', '\tAnoop\n']) {
    assert.equal(isHumanArmer(who), true, `${JSON.stringify(who)} should arm it`);
  }
});

// ── legacy state on disk ───────────────────────────────────────────────────

test('a stored LIVE is honoured at ASSIST — the app may act, but needs a click', () => {
  const r = evaluate({ mode: 'live', armedBy: 'anoop' });
  assert.equal(r.effectiveMode, 'assist');
  assert.equal(r.allowed, true);
  assert.match(r.summary, /until you approve it/i);
});

test('a stored SHADOW is honoured at OFF — it never placed anything, and still does not', () => {
  const r = evaluate({ mode: 'shadow', armedBy: 'anoop' });
  assert.equal(r.effectiveMode, 'off');
  assert.equal(r.allowed, true, 'OFF is a valid state, not a refusal');
});

test('a stored LIVE still cannot bypass the armer check', () => {
  // The migration must not launder a legacy value past the one surviving gate.
  const r = evaluate({ mode: 'live', armedBy: 'ws-session-99' });
  assert.equal(r.allowed, false);
  assert.equal(r.effectiveMode, 'off');
});

// ── the badge ──────────────────────────────────────────────────────────────

test('the badge is never ambiguous about who is in charge', () => {
  assert.match(badge({ effectiveMode: 'assist' }).text, /ASSIST/);
  assert.equal(badge({ effectiveMode: 'assist' }).tone, 'assist');
  assert.match(badge({ effectiveMode: 'off' }).text, /YOU ARE TRADING/);
  assert.equal(badge({ effectiveMode: 'off' }).tone, 'off');
  // A retired or unknown mode must read as the human trading, never as the app.
  for (const eff of ['live', 'shadow', 'control', undefined, null, 'junk']) {
    assert.match(badge({ effectiveMode: eff }).text, /YOU ARE TRADING/,
      `effectiveMode ${JSON.stringify(eff)} must not claim the app is trading`);
  }
  assert.match(badge(null).text, /YOU ARE TRADING/);
  assert.match(badge(undefined).text, /YOU ARE TRADING/);
});

// ── the two modules agree ──────────────────────────────────────────────────

test('the gate and the modes module agree on the mode list', () => {
  // Required so a mode that exists in one file cannot be silently unknown — and
  // therefore read as off — in the other.
  const modes = require('../autonomy-modes.js');
  assert.deepEqual(MODES, modes.MODES);
  assert.deepEqual(MODES, ['off', 'assist']);
});

test('the gate imports normaliseMode rather than keeping a second copy', () => {
  // Two migration policies would mean a legacy value resolving differently
  // depending on which module read it first.
  const modes = require('../autonomy-modes.js');
  for (const v of ['live', 'shadow', 'control', 'assist', 'off', 'junk', null]) {
    assert.equal(normaliseMode(v), modes.normaliseMode(v), `disagreed on ${JSON.stringify(v)}`);
  }
});

test('the evidence bar and its waiver are GONE from the surface', () => {
  // Not merely unused — not exported, so nothing can read a threshold that no
  // longer gates anything and present it as a live requirement.
  const gate = require('../autonomy-gate.js');
  assert.equal(gate.LIVE_REQUIREMENTS, undefined);
  assert.equal(gate.evidenceOverrideFor, undefined);
  assert.equal(gate.WAIVABLE_REQUIREMENTS, undefined);
});

test('evaluate tolerates the evidence/opts arguments its callers still pass', () => {
  // server.js builds a per-playbook evidence object and scripts/autonomy-report
  // passes rules. Both are now ignored; neither may throw or change the verdict.
  const bare = evaluate(ARMED);
  const withExtras = evaluate(ARMED, { playbook: 'C-ADX', resolvedTrades: 3, profitFactor: 8.26 },
    { rules: { autonomyGate: { evidenceBarOverride: { 'C-ADX': { enabled: true } } } } });
  assert.deepEqual(withExtras, bare, 'the extra arguments must change nothing at all');
});
