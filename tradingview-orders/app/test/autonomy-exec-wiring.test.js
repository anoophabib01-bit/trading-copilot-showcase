'use strict';
// ── autonomy-exec-wiring.test.js (2026-09-23) ──────────────────────────────
// autonomy-exec.js is a pure decision and its own test file proves it decides
// correctly. This file proves the DECISION IS REACHED and that reaching it did
// not create a second order path — the failure mode that matters, because a
// module nothing calls reads exactly like a working feature.
//
// Same convention as date-anchor.test.js: read server.js as source and assert on
// the shape of the wiring, since server.js has no importable entry point.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const src = read('server.js');

test('autonomy-exec is required exactly once', () => {
  const hits = src.match(/require\('\.\/autonomy-exec'\)/g) || [];
  assert.equal(hits.length, 1, 'expected exactly one require of ./autonomy-exec');
});

test('armSetup asks the question on the ticket-offer path', () => {
  const i = src.indexOf('decideAutoSubmit({');
  assert.ok(i > 0, 'server.js never calls autonomy-exec.decideAutoSubmit — the feature would be dead code');
  const block = src.slice(i, i + 420);
  assert.match(block, /offer:\s*offer/, 'the ticket offer must be the thing being submitted');
  assert.match(block, /liveOrdersEnabled:\s*process\.env\.TV_ALLOW_LIVE_ORDERS/, 'the arming flag must be read live, not cached');
});

test('THE GATE IS ASKED, NOT THE MODE — evaluateAutonomy(), never currentAutonomyMode()', () => {
  const i = src.indexOf('decideAutoSubmit({');
  const block = src.slice(i, i + 420);
  assert.match(block, /gate:\s*evaluateAutonomy\(\)/,
    'an unattended order must answer to the mode the gate GRANTED, not the one that was requested');
  assert.doesNotMatch(block, /gate:\s*currentAutonomyMode/,
    'currentAutonomyMode() is the REQUESTED mode and is deliberately allowed to disagree with the gate');
});

test('the unattended order reuses handleTradeConfirm with ws = null — no second order path', () => {
  assert.match(src, /handleTradeConfirm\(null,\s*autoDecision\.payload\)/,
    'the unattended path must call handleTradeConfirm(null, payload)');
  // handleTradeConfirm must still be DEFINED once and CALLED only from the two
  // known places: the Confirm button's message handler and this new one.
  const defs = src.match(/async function handleTradeConfirm\(/g) || [];
  assert.equal(defs.length, 1, 'handleTradeConfirm must remain a single definition');
  const calls = src.match(/handleTradeConfirm\(/g) || [];
  assert.equal(calls.length, 3, 'expected 3 occurrences: 1 definition + the ws dispatch + the unattended call, got ' + calls.length);
});

test('the unattended path never touches the MCP order tools directly', () => {
  const i = src.indexOf('decideAutoSubmit({');
  // From the decision to the end of the enclosing ticket block.
  const block = src.slice(i, src.indexOf('} else if (offer.mode && autonomyModes.canExecute(offer.mode))', i));
  assert.doesNotMatch(block, /mcpBridge|placeMarketOrder|trading_place/,
    'the decision must route through handleTradeConfirm, never call an order tool itself');
});

test('the ticket is still BROADCAST before it is submitted — he sees what the app did', () => {
  const offered = src.indexOf("recordLiveEvent('decision', 'TICKET-OFFERED'");
  const decided = src.indexOf('decideAutoSubmit({');
  assert.ok(offered > 0 && decided > 0);
  assert.ok(offered < decided, 'the ticket card must be emitted first, so an unattended order is observable in the app');
});

test('a refused unattended submit is recorded, but only inside an executing mode', () => {
  const i = src.indexOf("event: 'auto-submit-refused'");
  assert.ok(i > 0, 'refusals must be recorded — they are the finding about why nothing acted');
  const block = src.slice(Math.max(0, i - 400), i);
  assert.match(block, /canExecute\(currentAutonomyMode\(\)\)/,
    'in SHADOW/OFF this is the normal path and recording it every setup would bury the signal');
});

test('an unattended submit is announced as its own ledger event', () => {
  assert.match(src, /recordLiveEvent\('decision', 'AUTO-SUBMIT'/, 'a real order with nobody watching must be unmissable in the record');
});

// ── the protection half ────────────────────────────────────────────────────

test('the protection guard resolves its levels FROM THE ORDER, not from the fixed band', () => {
  assert.match(src, /positionProtection\.resolveProtectionLevels\(/, 'enforcePositionProtection must compose band and order');
  assert.match(src, /autonomyStore\.readPlacedOrders\(DATA_DIR\)/, 'the placed orders are the source for a machine trade.');
  // The composed levels must be what decide() is handed. If this reverts to
  // ap.stopLossUsd, a machine trade is silently protected at the band again —
  // which is the exact defect this change removes.
  assert.match(src, /stopLossUsd:\s*lv\.stopLossUsd/, 'decide() must receive the composed stop');
  assert.match(src, /takeProfitUsd:\s*lv\.takeProfitUsd/, 'decide() must receive the composed target');
  const block = src.slice(src.indexOf('function enforcePositionProtection'));
  const head = block.slice(0, block.indexOf('const verdict = positionProtection.decide('));
  assert.doesNotMatch(head.slice(head.indexOf('const verdict')), /ap\.stopLossUsd/);
});

test('the levels are resolved ONCE per position, not on every poll', () => {
  assert.match(src, /if \(!positionProtectionState\.levels\) \{/, 're-resolving each poll would let an unrelated order move a live stop');
});

test('a new position resets the latches AND the levels', () => {
  // Two reset sites, and each must clear the levels as well as the latches. A
  // stale level carried into a new position would protect it at the PREVIOUS
  // trade's stop — the same class of bug as the latch that left a 20-lot
  // unprotected on 2026-09-03, one field over.
  assert.match(src, /positionProtectionState = \{ key: null, attempted: false, blindFired: false, closeFailures: 0, peakUsd: null, levels: null, order: null \};/,
    'the FLAT reset must clear the levels');
  assert.match(src, /positionProtectionState = \{ key: posKey, attempted: false, blindFired: false, closeFailures: 0, peakUsd: null, levels: null, order: null \};/,
    'the NEW-POSITION reset must clear the levels');
});

test('the recency window is bounded so a stale order cannot adopt a hand-taken trade', () => {
  const m = src.match(/const PROTECTION_ORDER_MATCH_MS = ([^;]+);/);
  assert.ok(m, 'the match window must be a named constant');
  const ms = Function('return ' + m[1])();
  assert.ok(ms > 0 && ms <= 2 * 60 * 60 * 1000, 'window must be finite and under two hours, got ' + ms);
});
