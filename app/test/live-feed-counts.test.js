'use strict';
// ── live-feed-counts.test.js (2026-09-23) ─────────────────────────────────
// Two live-feed bugs fixed the same day, pinned at the source level:
//
//   1. THE PANEL DROPPED THE COUNTS. enforceAccountInvariant rebuilt its live
//      read with dayPnl alone, so DayPnl.dayCounts() saw connected:true with
//      no tradeCount field and pinned Trades 0/20 all day while the feed had
//      counted the real trades. acc.tradeCount is an ENFORCEMENT input
//      (computeMechanicalGoNogo's overTradeLimit) — not cosmetic.
//
//   2. THE UNRECORDABLE ROW WAS NEVER RETRIED. A trade that closed while the
//      positions panel was unreadable folded with no entry/exit prices; the
//      writer refused it and the self-heal only enriched rows already IN the
//      day record. The walk confirms the same round trip minutes later, so
//      the heal now patches the feed-state row from the walk and lets the
//      normal self-heal write it.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

test('the panel live read carries tradeCount and maxSize, not dayPnl alone', () => {
  // The bug was the object literal { connected: true, dayPnl: liveDayPnlRaw }.
  assert.ok(ui.includes('liveTradeCountRaw'), 'the raw count is never read from the guardrail live state');
  assert.ok(ui.includes('tradeCount: liveTradeCountRaw'), 'the folded live read must carry tradeCount');
  assert.ok(ui.includes('maxSize: liveMaxSizeRaw'), 'and maxSize, or liveMaxSize stays 0');
  assert.ok(!/liveConnected ? { connected: true, dayPnl: liveDayPnlRaw }/.test(ui),
    'the count-less object literal is the bug — it must not come back');
});

test('the feed-state heal retries rows the writer refused, from the walk', () => {
  assert.ok(srv.includes('healedUnrecordable'), 'the unrecordable-row heal is missing');
  const i = srv.search(/heal the unrecordable from the walk/i);
  assert.ok(i > 0, 'the heal comment block is missing');
  const block = srv.slice(Math.max(0, i - 200), i + 2600);
  assert.ok(block.includes('enrichRowsFromWalk(asDayRows, walk.closed)'), 'it must use the same walk enrichment as the stored-row repair');
  assert.ok(block.includes('isWritableFoldedTrade(src)'), 'and only rows the writer refused may be patched');
  assert.ok(block.includes('persistTVBrokerFeedState()'), 'the healed prices must persist to the feed state file');
});

test('the heal keeps the split that stops the every-poll retry loop', () => {
  assert.ok(srv.includes('_unrecordableFoldSig'), 'the once-per-change announcement must survive beside the heal');
});

// ── the 2026-09-23 CANNOT-REDUCE badge outliving its position ────────────────
// ── the 2026-09-23 panel tour (tab cycling) ────────────────────────────────
test('the panel tour is scheduled and walks all four broker tabs', () => {
  assert.ok(srv.includes('trading_panel_tour'), 'the tour tool is never called');
  assert.ok(srv.includes('5 * 60 * 1000'), 'the 5-minute schedule is missing');
  const i = srv.indexOf('async function panelTourTick(');
  assert.ok(i > 0, 'panelTourTick is missing');
  const block = srv.slice(i, i + 1200);
  assert.ok(block.includes('tvOrderPlacementInFlight'), 'the tour must never run while a real order is in flight');
  assert.ok(block.includes('replayReviewActive'), 'and never while the chart is replayed');
});

test('a stale Account Summary is repainted automatically, not just warned about', () => {
  assert.ok(srv.includes('repairStaleSummary'), 'the summary repair is missing');
  const i = srv.indexOf('async function repairStaleSummary(');
  const block = srv.slice(i, i + 1100);
  assert.ok(block.includes("table: 'summary'"), 'it must visit the summary tab specifically');
  assert.ok(block.includes("tvBrokerSummaryStaleLogged = false"), 'a repaired summary must be re-judged on the next poll');
  const j = srv.indexOf('summaryRepairLastAt = Date.now()');
  assert.ok(j > 0, 'the stale-detection poll must fire the repair (cooldown-gated)');
});

test('the failed-reduce badge clears once the position is back within the cap', () => {
  const i = srv.indexOf('clearing the failed-reduce badge');
  assert.ok(i > 0, 'the clear is missing — the CANNOT REDUCE badge would outlive the position');
  const block = srv.slice(i - 500, i + 200);
  assert.ok(block.includes('lastActionFailed = null'), 'it must actually clear the latch');
  assert.ok(block.includes('Number(net.size) > Number(cfg.sizeCap)'), 'it must key on the read being back within the cap');
});
