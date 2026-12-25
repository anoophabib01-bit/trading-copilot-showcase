'use strict';
// ── tier3-wiring.test.js (2026-09-23) ──────────────────────────────────────
// Tier 3's whole risk is a chart in REPLAY being read as live. The guard flag
// must gate every chart reader, the start must refuse unless flat and not live,
// and the boot must stop a replay left over from a dead session. Pinned here.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the panel repair watchdog exists and is scheduled', () => {
  assert.ok(src.includes('async function panelRepairWatchdogTick('), 'panelRepairWatchdogTick is gone');
  assert.ok(src.includes('panelRepairWatchdogTick().catch'), 'it is never scheduled');
  const i = src.indexOf('async function panelRepairWatchdogTick(');
  const body = src.slice(i, i + 1400);
  assert.ok(body.includes('trading_ensure_panel_ready'), 'the repair must mount the panel');
  assert.ok(body.includes('trading_refresh_panel_table'), 'and force-render the stale tables');
  assert.ok(body.includes('trading_get_account'), 'and re-check the outcome instead of assuming');
});

test('the replay flag gates EVERY chart reader', () => {
  const d = src.indexOf('async function dCheckOnce(');
  assert.ok(src.slice(d, d + 700).includes("if (replayReviewActive) return done('replay')"), 'D monitor is not gated');
  assert.ok(src.includes('if (replayReviewActive) return;   // a replayed bar must never be archived'),
    'the archive poller is not gated');
  assert.ok(src.includes('if (replayReviewActive) return null;   // never merge replayed bars'),
    'the bar recorder is not gated');
});

test('replay start refuses unless it can confirm flat and not live', () => {
  const i = src.indexOf("case 'replay-review-start':");
  const block = src.slice(i, i + 1500);
  assert.ok(block.includes("currentAutonomyMode() === 'live'"), 'LIVE must refuse');
  assert.ok(block.includes('cannot confirm flat'), 'an unconfirmed flat must refuse');
  assert.ok(block.includes('a position is open'), 'an open position must refuse');
  assert.ok(block.includes("replayReviewActive = true"), 'and only then arm the flag');
});

test('replay stop clears the flag and returns the chart to realtime', () => {
  const i = src.indexOf("case 'replay-review-stop':");
  const block = src.slice(i, i + 600);
  assert.ok(block.includes("replay_stop"), 'must call replay_stop');
  assert.ok(block.includes('replayReviewActive = false'), 'must clear the flag');
});

test('the boot stops a replay left over from a dead session', () => {
  const i = src.indexOf('async function replayBootSafety()');
  assert.ok(i > 0, 'replayBootSafety is gone');
  const body = src.slice(i, i + 700);
  assert.ok(body.includes('replay_status'), 'must check replay state first');
  assert.ok(body.includes('replay_stop'), 'and force-stop when active');
  assert.ok(src.includes('replayBootSafety().catch'), 'and it is called at boot');
});

test('nothing in tier 3 places or modifies an order', () => {
  const i = src.indexOf('async function panelRepairWatchdogTick(');
  const body = src.slice(i, i + 2600);
  for (const banned of ['placeMarketOrder', 'handleTradeConfirm', 'trading_cancel_order', 'replay_trade']) {
    assert.ok(!body.includes(banned), 'tier 3 must not reach ' + banned);
  }
});
