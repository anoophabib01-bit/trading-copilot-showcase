'use strict';
// ── in-trade-selfheal.test.js (2026-09-23) ─────────────────────────────────
// Live failure this pins: at 13:59 IST the positions table read EMPTY for one
// poll (G28 "UNREADABLE - the table was stale, not flat") and was force-re-
// rendered back to one row. The empty read swallowed the open transition, so no
// 'opened' event was emitted, inTradeState.thesis stayed null, inTradeTick()
// returned immediately, and IN TRADE was silent for the WHOLE position with
// nothing in the log to say so.
//
// Entering a trade must not be a one-shot transition with no recovery.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function watchBody() {
  const start = src.indexOf('function inTradeWatch(');
  assert.ok(start > 0, 'inTradeWatch is gone');
  const end = src.indexOf('async function inTradeTick(', start);
  assert.ok(end > start, 'could not find the end of inTradeWatch');
  return src.slice(start, end);
}

test('inTradeWatch still enters on the normal opened/flipped events', () => {
  const b = watchBody();
  assert.ok(b.includes("if (e.kind === 'opened') inTradeEnter(e, rows)"), 'the normal path must remain');
  assert.ok(b.includes("e.kind === 'closed'"), 'and the close/reset path');
});

test('it SELF-HEALS when a position is open but no thesis was formed', () => {
  const b = watchBody();
  assert.ok(b.includes('!inTradeState.thesis'), 'the heal must be gated on a missing thesis');
  assert.ok(b.includes('positionEvents.diffPositions([], rows)'),
    'it must ask the SAME module what is open, not re-implement row parsing');
  assert.ok(b.includes('inTradeEnter(_open[0], rows)'), 'and then enter the trade');
});

test('the self-heal is ANNOUNCED, never silent', () => {
  const b = watchBody();
  assert.ok(b.includes('SELF-HEAL'),
    'a silent heal leaves the next reader believing the watch was live from the entry');
});

test('the heal runs BEFORE the tick, so a rescued trade is watched this pass', () => {
  const b = watchBody();
  const heal = b.indexOf('SELF-HEAL');
  const tick = b.indexOf('if (inTradeState.thesis) inTradeTick();');
  assert.ok(heal > 0 && tick > heal, 'the heal must come before the tick');
});

test('the heal cannot fire when nothing is open', () => {
  const b = watchBody();
  assert.ok(b.includes('Array.isArray(rows) && rows.length'),
    'an empty rows read must not synthesise a phantom trade');
});

// Live failure this pins: 2026-11-02 15:04 IST, a 6-second trade. The account
// poll adopted an empty re-render into tvLastPositions before the watch ran, so
// no 'closed' event fired and IN TRADE ticked on a closed trade.
const { nextFlatReads, FLAT_READS_TO_LEAVE } = require('../in-trade');

test('a missed close is healed by two proven-flat reads, never by one', () => {
  const one = nextFlatReads(0, true, [], false);
  assert.strictEqual(one, 1);
  assert.ok(one < FLAT_READS_TO_LEAVE, 'one empty read can be a stale table');
  assert.ok(nextFlatReads(one, true, [], false) >= FLAT_READS_TO_LEAVE);
});

test('a row, an unproven flat, a failed read or no trade all restart the count', () => {
  assert.strictEqual(nextFlatReads(1, true, [{ Symbol: 'MNQZ6' }], false), 0);
  assert.strictEqual(nextFlatReads(1, true, [], true), 0);
  assert.strictEqual(nextFlatReads(1, true, null, false), 0);
  assert.strictEqual(nextFlatReads(1, false, [], false), 0);
});

test('the watch heals a missed close before the tick, and says so', () => {
  const b = watchBody();
  const heal = b.indexOf('no close event came');
  assert.ok(heal > 0 && heal < b.indexOf('if (inTradeState.thesis) inTradeTick();'));
  assert.ok(src.includes('inTradeWatch(events, rows, !!flatUnproven)'), 'an unproven flat must reach the heal');
});

test('leaving a trade tells the panel the account is flat', () => {
  const start = src.indexOf('function inTradeLeave(');
  const body = src.slice(start, src.indexOf('function inTradeWatch(', start));
  assert.match(body, /broadcast\(\{ type: 'in-trade', tick: true, state: null/);
});
