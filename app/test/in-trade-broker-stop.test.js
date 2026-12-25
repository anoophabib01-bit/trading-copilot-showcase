'use strict';
// ── in-trade-broker-stop.test.js (2026-09-25) ───────────────────────────────
// IN TRADE used to read a trade's stop/target ONLY from the app's own record
// of placed orders, so a position Anoop opened directly in TradingView (with a
// broker-side bracket) read as "no stop on the order / no R computed". The fix
// recovers those levels from the broker's WORKING orders and re-forms the
// thesis so R maths runs. Pinned at the source level.
//
// ── REVISED 2026-10-02 (J2 of JEV_GAP_PLAN.md) ──────────────────────────────
// The 2026-09-25 fix did not work, and this file asserted the reason it did not.
// Measured over 280 live reads: an R was computable on 11 of them, 3.9%.
//
// The test below used to assert "the recovery fires ONCE, not every tick" and
// that `!inTradeState.brokerLevelsChecked` gated it. Both were true of the code
// and both were the defect: the flag was assigned BEFORE the await, so a single
// early null disabled R maths for the whole position — and a bracket submitted a
// second after the fill, which is the normal case, was never seen. A test can
// pin a bug as faithfully as it pins a fix, and this one did.
//
// That assertion is therefore SUPERSEDED rather than deleted, and the reasoning
// is kept here because "why is this a schedule now" is the question a future
// reader will ask. The new contract (bounded backoff, flag only on a resolved
// answer, re-read for a moved stop, the lock, the ticker) lives in
// test/in-trade-levels.test.js. What stays here is the narrower, still-true
// claim this file was written for: the recovery reads the broker's working
// orders, re-validates what it finds, and never invents a level.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

/** The whole helper, however long its header grows. */
function helper() {
  const i = srv.indexOf('async function inTradeBrokerLevels(');
  assert.ok(i > 0, 'inTradeBrokerLevels missing');
  const j = srv.indexOf('\nfunction inTradeEnter(', i);
  assert.ok(j > i, 'could not find the end of the helper');
  return srv.slice(i, j);
}

test('the broker-level recovery helper exists and reads working orders', () => {
  const block = helper();
  assert.ok(block.includes("callTool('trading_get_orders'"), 'it must read the broker orders');
  assert.ok(block.includes("status: 'Working'"), 'only WORKING orders carry an open stop/target');
  assert.ok(block.includes("'Stop Loss'") && block.includes("'Take Profit'"), 'it must read the bracket columns');
});

test('the recovery is a schedule that runs for the life of the position', () => {
  // SUPERSEDES the 2026-09-25 assertion "fires once, not every tick" — see the
  // header. Firing once was the bug.
  //
  // It also supersedes J2's own first draft, which stopped after a 120s burst.
  // Reading the history back the same day refuted that: of five real brackets,
  // three became readable only after 120s, one of them 51 minutes into the trade.
  // He manages stops by hand, so there is no point at which "no bracket yet"
  // becomes "no bracket ever".
  const i = srv.indexOf('function inTradeRecoverLevels(');
  assert.ok(i > 0, 'the recovery engine is missing');
  const block = srv.slice(i, i + 4000);
  assert.ok(block.includes('thesis.hasLevels === true'), 'it must know whether a stop is already known');
  assert.ok(block.includes('enriched.hasLevels'), 'only adopt the recovered levels if they actually validate');
  assert.ok(block.includes('levelsNextAtMs'), 'attempts must be scheduled, not fired once at the open');
  assert.ok(!block.includes('levelsNextAtMs = Infinity'),
    'nothing may permanently disable the search — that was the original defect');
});

test('the latch resets with the position', () => {
  assert.ok(srv.includes('inTradeState.brokerLevelsChecked = false'), 'the latch must reset on enter/leave');
});

test('recovery never invents a level — it reads the broker and re-validates', () => {
  const block = helper();
  assert.ok(block.includes('Number.isFinite(n) && n > 0'), 'a non-positive/unreadable level is refused');
  assert.ok(!block.includes('placeMarketOrder') && !block.includes('handleTradeConfirm'),
    'this is advisory — it must not touch the order path');
  // A stop on the wrong side of the entry is not a stop. formThesis() enforces
  // that, and the recovery must go through it rather than assigning the number.
  const i = srv.indexOf('function inTradeRecoverLevels(');
  const engine = srv.slice(i, i + 4000);
  assert.ok(engine.includes('inTrade.formThesis('),
    'recovered levels must be re-validated through formThesis, not written onto the thesis');
});
