// node --test test/position-summary.test.js
// Step 8 of the post-soak plan (2026-11-20). Two bugs found together on the live futures desk, with MNQ 2 lots
// and MGC 4 lots open: the trade card read only positions[0], and on NinjaTrader it could not read entry or open
// P&L at all. position-summary.js has the full story.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8').replace(/\r\n/g, '\n');
const { summarize, cardTitle, fromRows, field } = require(path.join(UI, 'position-summary.js'));
const rootOf = (s) => String(s).replace(/[A-Z]\d{1,2}$/, '');

// Exactly what the live desk held on 2026-11-20 — MNQ listed FIRST, MGC the larger.
const live = [
  { symbol: 'MNQZ6', side: 'long', size: 2, hasStop: true, holdSec: 40000 },
  { symbol: 'MGCZ6', side: 'long', size: 4, hasStop: false, holdSec: 39000 },
];
// The live NinjaTrader rows, verbatim from the desk's broker message.
const nt8Rows = [{ Symbol: 'MNQZ6', Side: 'Buy', Qty: '2', 'Avg Fill Price': '27564.125' }, { Symbol: 'MGCZ6', Side: 'Buy', Qty: '4', 'Avg Fill Price': '3631.75' }];

// ── 1. every position, not the first ─────────────────────────────────────────────────────────────────────────
test('size is the LARGEST position — the one the server guard acts on — not whichever is listed first', () => {
  const s = summarize(live);
  assert.equal(s.size, 4, 'MGC 4, not MNQ 2');
  assert.equal(s.largest.symbol, 'MGCZ6');
});

test('one position without a stop means the trade is not protected', () => {
  assert.equal(summarize(live).hasStop, false, 'MNQ has a stop, MGC does not: NOT protected');
  assert.equal(summarize(live).noStopHoldSec, 39000, 'timed from the unprotected position');
});

test('a stop counts as set only when every position has one; unknown stays unknown', () => {
  assert.equal(summarize([{ size: 1, hasStop: true }, { size: 1, hasStop: true }]).hasStop, true);
  assert.equal(summarize([{ size: 1, hasStop: true }, { size: 1, hasStop: null }]).hasStop, null, 'not "set" while one is unread');
});

test('the card names every position, largest first', () => {
  assert.equal(cardTitle(summarize(live), rootOf), 'TRADE · 2 POSITIONS · MGC LONG 4, MNQ LONG 2');
});

test('a single position reads exactly as before', () => {
  const one = summarize([{ symbol: 'MNQZ6', side: 'short', size: 3, hasStop: true, holdSec: 60 }]);
  assert.equal(cardTitle(one, rootOf), 'TRADE · SHORT 3 MNQ');
  assert.equal(one.size, 3);
  assert.equal(one.hasStop, true);
});

test('nothing open, or only zero-size leftovers: no summary', () => {
  assert.equal(summarize([]), null);
  assert.equal(summarize(null), null);
  assert.equal(summarize([{ symbol: 'X', size: 0 }]), null);
});

test('the card dates the trade from the OLDEST position', () => {
  assert.equal(summarize(live).holdSec, 40000);
});

// ── 2. NinjaTrader's field names ─────────────────────────────────────────────────────────────────────────────
test('NinjaTrader\'s "Avg Fill Price" is read — the old lookup of "Avg fill price" never matched it', () => {
  assert.equal(nt8Rows[0]['Avg fill price'], undefined, 'the bug: the TradingView spelling is not on NinjaTrader rows');
  assert.equal(fromRows([nt8Rows[0]]).avg, 27564.125, 'fixed: one position, its real entry');
});

test('both platforms\' spellings of open P&L are read, and any case or punctuation', () => {
  assert.equal(field({ 'Unrealized P&L': '-12.5' }, ['unrealizedpnl', 'unrealizedpl']), '-12.5', 'NinjaTrader');
  assert.equal(field({ 'Unrealized PnL': '−40' }, ['unrealizedpnl', 'unrealizedpl']), '−40', 'TradingView');
  assert.equal(fromRows([{ 'Unrealized PnL': '−' + '40.00' }]).upnl, -40, 'a typographic minus is still negative');
  assert.equal(fromRows([{ avg_fill_price: '100.5' }]).avg, 100.5);
});

test('several positions: no single entry price, open P&L summed', () => {
  const r = fromRows([{ 'Avg Fill Price': '1', 'Unrealized P&L': '-100' }, { 'Avg Fill Price': '2', 'Unrealized P&L': '30.5' }]);
  assert.equal(r.avg, null, 'one entry price would describe one position and mislead about the other');
  assert.equal(r.upnl, -69.5);
});

test('a partial sum is never shown as the total open P&L', () => {
  // The live desk's rows carry no P&L at all; one row reporting it must not make the other look flat.
  assert.equal(fromRows(nt8Rows).upnl, null);
  assert.equal(fromRows([{ 'Unrealized P&L': '-100' }, { Symbol: 'X' }]).upnl, null);
});

test('no rows, no entry', () => {
  assert.equal(fromRows([]), null);
  assert.equal(fromRows(undefined), null);
});

// ── the screen wiring ────────────────────────────────────────────────────────────────────────────────────────
test('no positions[0] read is left in the card or the broker handler', () => {
  const ws = read('live-ws.js');
  assert.doesNotMatch(ws, /\(window\.PP_PROTECTION\.positions \|\| \[\]\)\[0\]/, 'card rules read every position');
  assert.doesNotMatch(ws, /m\.positions\.positions\[0\]/, 'broker rows read every row');
});

test('the card, its rules and its no-stop timer all read the summary', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /function openSummary\(\)/);
  assert.match(ws, /return \{ size: sum \? sum\.size : null, cap: cap != null \? cap : null, hasStop: sum \? sum\.hasStop : null \};/);
  assert.match(ws, /sum\.hasStop === false && sum\.noStopHoldSec >= 20/);
  assert.match(ws, /window\.PPPositionSummary\.fromRows\(rows\)/);
});

test('without the helper the card falls back to the old first-position read rather than going blank', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /if \(window\.PPPositionSummary\) return window\.PPPositionSummary\.summarize\(list\);\n\s+var p = \(list \|\| \[\]\)\[0\];/);
});

test('the page loads the helper before live-ws.js', () => {
  const html = read('Workspace live.html');
  const at = html.indexOf('<script src="position-summary.js"></script>');
  assert.ok(at > 0 && at < html.indexOf('<script src="live-ws.js"></script>'));
});
