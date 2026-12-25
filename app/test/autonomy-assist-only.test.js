'use strict';
// ── ONE MODE: ASSIST (2026-10-01) ──────────────────────────────────────────
// Anoop: "instead of confusing in 4 modes lets merge all the modes into just
// one as ASSIST."
//
// This file replaces test/autonomy-gate-override.test.js, which tested the
// CONTROL evidence-bar WAIVER — a named, dated grant in rules.json that let
// C-ADX trade unattended against 3 resolved trades on a bar of 40. That waiver
// was ACTIVE until today, so unattended execution was genuinely reachable.
//
// The old file's job was to make sure the waiver could not widen past what was
// granted. This file's job is larger and simpler: make sure the thing it
// guarded cannot exist at all. Removing the rung is a strictly bigger safety
// margin than bounding the waiver was, so these assertions replace those.
//
// Everything here is a CROSS-MODULE invariant. The per-module behaviour lives
// in autonomy-modes.test.js and autonomy-gate.test.js; what this file catches
// is one file being updated and another not.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const modes = require('../autonomy-modes.js');
const gate = require('../autonomy-gate.js');
const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

// ── the deployed config ────────────────────────────────────────────────────

test('the deployed rules.json configures exactly one mode, and it is assist', () => {
  const block = RULES.autonomyModes || {};
  const real = Object.keys(block).filter((k) => !k.startsWith('_'));
  assert.deepEqual(real, ['assist'],
    'anything other than "assist" here is either unread (harmless but confusing) or a second mode');
});

test('the retired blocks are kept as a record, and are unreadable by the module', () => {
  const block = RULES.autonomyModes || {};
  // Kept, because the reasoning in them is the record of decisions actually made.
  assert.ok(block._retired_shadow, 'the shadow config should be preserved for the record');
  assert.ok(block._retired_control, 'the control config should be preserved for the record');
  // But unreachable: CONFIG_KEY is the only path from a mode id to a config key.
  assert.deepEqual(Object.keys(modes.CONFIG_KEY), ['assist']);
  for (const k of Object.keys(modes.CONFIG_KEY)) {
    assert.ok(!k.startsWith('_'), 'no mode may resolve to a retired/underscore key');
  }
});

test('THE WAIVER IS RETIRED, not merely unused', () => {
  // An evidenceBarOverride sitting live in config with no reader is exactly the
  // shape of this repo's worst bugs: it reads as an active grant to anyone
  // opening the file.
  const g = RULES.autonomyGate || {};
  assert.ok(g._retired, 'autonomyGate must be explicitly marked retired');
  assert.equal(g.evidenceBarOverride, undefined,
    'the override must not remain at the top level where it reads as active');
  assert.ok(g._was, 'the previous block is kept nested, for the record');
});

test('no reachable config can name a per-trade cap looser than the global', () => {
  // The merge must not have lost the one safety property this layer exists for.
  const cap = modes.riskCapUsd(RULES, 'assist');
  assert.ok(cap <= Number(RULES.perTradeMaxLoss),
    `assist cap ${cap} must never exceed the global ${RULES.perTradeMaxLoss}`);
});

test('the deployed config still arms ASSIST — the merge did not switch it off', () => {
  // He was running ASSIST when he asked for the merge. Silently disabling it
  // would be a behaviour change he did not request.
  assert.equal(RULES.autonomyEnabled, true, 'the master switch must still be on');
  assert.equal(modes.isModeEnabled(RULES, 'assist'), true);
});

// ── unattended execution is not reachable from anywhere ────────────────────

test('ASSIST is the only executing mode, in both modules', () => {
  assert.deepEqual([...modes.EXECUTING_MODES], ['assist']);
  assert.deepEqual(modes.MODES, gate.MODES);
  assert.deepEqual(modes.MODES, ['off', 'assist']);
});

test('the gate can return only off or assist, for any input', () => {
  // Exhaustive over every mode string this app has ever persisted, crossed with
  // every armer shape. Nothing may produce a third effective mode.
  const seen = new Set();
  for (const mode of ['off', 'assist', 'shadow', 'live', 'control', 'ASSIST', '', null, undefined, 'junk']) {
    for (const armedBy of ['anoop', 'Anoop', 'cron', 'ws-1', '', null, undefined]) {
      seen.add(gate.evaluate({ mode, armedBy }).effectiveMode);
    }
  }
  assert.deepEqual([...seen].sort(), ['assist', 'off']);
});

test('a legacy mode can never gain MORE authority than it had', () => {
  // The direction of every migration, asserted as a property rather than
  // case by case: shadow placed nothing, so it must still place nothing; live
  // could place unattended, so it must now require a click.
  assert.equal(modes.canExecute(modes.migrateMode('shadow')), false,
    'SHADOW placed nothing and must not become a mode that can');
  assert.equal(modes.migrateMode('live'), 'assist',
    'LIVE must land on the mode that requires approval, not keep its own authority');
});

// ── the surfaces agree with the code ───────────────────────────────────────

test('the renderer cannot claim the app is trading unattended', () => {
  const ui = read('renderer', 'app.js');
  const i = ui.indexOf('function applyControlUI(');
  assert.ok(i > 0);
  const body = ui.slice(i, i + 2600);
  assert.ok(!/CLAUDE IS TRADING/.test(body),
    'that badge described unattended execution, which no longer exists');
  assert.match(body, /nothing is placed until you approve it/,
    'and the surviving badge must say whose click places the order');
});

test('the store can still READ the retired folders', () => {
  // DATA/autonomy/shadow/ and control/ hold real recorded history. The
  // promotion decisions that folder separation existed to keep honest were made
  // against those files; a reader asked for them must still find them.
  const src = read('autonomy-store.js');
  assert.match(src, /MODE_FOLDER = \{[^}]*shadow:\s*'shadow'/, 'shadow must stay readable');
  assert.match(src, /MODE_FOLDER = \{[^}]*live:\s*'control'/, 'control must stay readable');
  assert.match(src, /\|\| 'assist';/, 'but an unknown mode must land where the live record is');
});

test('nothing in app/ still treats shadow or live as an enterable mode', () => {
  // A module left behind would read a legacy value as a mode it can act on.
  // Narrow on purpose: this looks for the ENTERABLE-mode shape
  // (autonomy-set / effectiveMode comparisons), not every string 'live' in the
  // codebase — 'live' is an ordinary word here (live feed, live orders).
  for (const f of ['autonomy-modes.js', 'autonomy-gate.js']) {
    const src = read(f);
    assert.ok(!/EXECUTING_MODES[^;]*'live'/.test(src), f + ' must not list live as executing');
  }
  const srv = read('server.js');
  assert.ok(!/effectiveMode === 'shadow'/.test(srv),
    "server.js must not branch on an effectiveMode of 'shadow' — it is unreachable");
  assert.ok(!/effectiveMode === 'live'/.test(srv),
    "server.js must not branch on an effectiveMode of 'live' — it is unreachable");
});
