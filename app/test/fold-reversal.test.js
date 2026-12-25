'use strict';
// ── fold-reversal.test.js — the reversal branch, pinned SYNTHETICALLY ────────
// LOOP_CLOSURE_PLAN.md R1. This is NOT a ground-truth replay of the kind
// replay-2026-08-20.test.js is. The money on 2026-09-17 — the one real reversal
// on record (long 6 @ 29686.00 -> short 6 @ 29649.83, one second apart) — has
// NEVER been reconciled against the broker. The only data on disk for that day
// is the fold's own output, so a replay would assert self-consistency, not
// correctness. The prices below echo that day's shape; the assertion is about
// the BRANCH LOGIC, and the header says so rather than pretending otherwise.
//
// THREE CASES, each with a stated posture:
//
// CASE 1 — clean flip, one round trip per poll. Current code should PASS:
// the 2026-08-20 backstop books the first leg on the round-trip count alone,
// and the reversed leg's sizeSeenThisTrade starts from the open position.
//
// CASE 2 — a reversal AND another close landing in ONE poll (count +2). The
// residual bug from the plan's section 2: the booking branch advances its
// bookmark in one step and books ONE trade for the combined balance move, so
// the second round trip is never booked. INTENDED behaviour below is written
// as a todo test: the split cannot be derived from real data (the walk's own
// records carry pnlUnknown:true — it deliberately computes no $), so the fix
// is to book one trade flagged merged:true and let no grade treat it as a
// single trade. An invented split is worse than an honest merge.
//
// CASE 2b — the same flip while the orders table is dark (closedRoundTrips
// null). The count branch cannot fire, so the flip merges into the next
// ordinary flat close. Current behaviour is PINNED even though it is wrong,
// so a future fix has a failing assertion to flip rather than an absence.
//
// Slot ownership of the 2026-09-17 rows (s1 vs s2, byte-identical from the
// cross-slot contamination incident) is NOT answered here — it is recorded as
// UNRESOLVED in the build report; every per-account figure for that day stays
// double-counted until Anoop or a broker statement settles it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fold, freshState, analyzeOrderWalk, istDayStartMs } = require('../tv-broker-feed.js');

// IST timestamp helper — same convention as replay-2026-08-20.test.js.
const T = (hhmmss) => {
  const parts = hhmmss.split(':').map(Number);
  return Date.UTC(2026, 8, 17, parts[0], parts[1], parts[2]) - 330 * 60 * 1000; // IST -> UTC
};
const DAY = istDayStartMs(T('12:00:00'));

const ord = (Side, Qty, price, hhmmss) => ({
  Symbol: 'MNQU6', Side, Qty: String(Qty), 'Filled Qty': String(Qty),
  'Avg Fill Price': String(price), 'Update Time': '2026-09-17 ' + hhmmss, Status: 'Filled',
});

// Drive the fold with the same poll shape pollTVBrokerAccount passes.
function pollSequence(balanceMoves, polls) {
  let s = freshState();
  let bal = 50000;
  const seen = [];
  for (const p of polls) {
    if (p.balDelta) bal += p.balDelta;
    const walk = analyzeOrderWalk(p.orders || [], DAY);
    s = fold(s, {
      balance: p.balance !== undefined ? p.balance : bal,
      isFlat: p.isFlat, openSize: p.openSize, nowMs: p.nowMs,
      hasNewFill: p.hasNewFill === true,
      closedRoundTrips: p.dark ? null : walk.closed.length,
      closedRoundTripRecords: p.dark ? null : walk.closed,
      walkTrusted: !p.dark,
    });
    seen.push(s);
  }
  return { final: s, steps: seen };
}

// ── CASE 1: the clean flip — both legs booked, each with its own size + P&L ──
test('CASE 1: a long->short flip books both legs separately, with own size and P&L', () => {
  const orders = [
    ord('Buy', 6, 29686.00, '14:00:10'),
    ord('Sell', 12, 29649.83, '14:01:18'),   // reversal: closes long 6, opens short 6
    ord('Buy', 6, 29670.25, '14:12:30'),     // closes the short
  ];
  const { final: st } = pollSequence({}, [
    { nowMs: T('09:00:00'), isFlat: true, openSize: 0, orders: [] },                 // baseline
    { nowMs: T('14:00:12'), isFlat: false, openSize: 6, orders: orders.slice(0, 1) },// long open
    { nowMs: T('14:01:20'), isFlat: false, openSize: 6, orders: orders.slice(0, 2), balDelta: -40 },  // flip seen via count
    { nowMs: T('14:12:32'), isFlat: true, openSize: 0, orders: orders.slice(0, 3), balDelta: -10 },   // short close
  ]);
  assert.equal(st.trades.length, 2, 'both legs must be booked');
  const [leg1, leg2] = st.trades;
  assert.equal(leg1.side, 'LONG');
  assert.equal(leg1.size, 6, 'first leg carries its own size');
  assert.equal(leg1.pnl, -40, 'first leg carries its own P&L');
  assert.equal(leg1.entryPrice, 29686.00);
  assert.equal(leg1.exitPrice, 29649.83);
  assert.equal(leg2.side, 'SHORT');
  assert.equal(leg2.size, 6, 'second leg sizeSeenThisTrade starts from the open position, not zero');
  assert.equal(leg2.pnl, -10, 'second leg carries its own P&L');
  assert.equal(leg2.entryPrice, 29649.83);
  assert.equal(leg2.exitPrice, 29670.25);
  assert.equal(st.dayPnl, -50);
});

// ── CASE 2: count advances by TWO in one poll — intended behaviour (todo) ────
test('CASE 2 (intended): two closes in one poll must be flagged merged:true, not silently lose one',
  { todo: 'LOOP_CLOSURE_PLAN R1 — known defect: current code books one un-flagged trade for both round trips; fix = merged:true flag (split not derivable: walk pnlUnknown)' },
  () => {
    const orders = [
      ord('Buy', 6, 29686.00, '14:00:10'),
      ord('Sell', 12, 29649.83, '14:01:18'),   // reversal
      ord('Buy', 6, 29670.25, '14:01:25'),     // short closed 7s later — both closes inside one poll gap
    ];
    const { final: st } = pollSequence({}, [
      { nowMs: T('09:00:00'), isFlat: true, openSize: 0, orders: [] },
      { nowMs: T('14:00:12'), isFlat: false, openSize: 6, orders: orders.slice(0, 1) },
      { nowMs: T('14:01:30'), isFlat: true, openSize: 0, orders: orders.slice(0, 3), balDelta: -50 },
    ]);
    // Intended: the combined trade is booked ONCE and stamped merged:true, so
    // no downstream grade treats two round trips as a single clean trade.
    assert.equal(st.trades.length, 1, 'a two-round-trip delta must never split silently');
    assert.equal(st.trades[0].merged, true, 'the combined trade must be flagged merged:true');
    assert.equal(st.trades[0].size, 6);
    assert.equal(st.trades[0].pnl, -50);
    assert.equal(st.dayPnl, -50);
  });

// ── CASE 2b: flip while the walk is dark — current (wrong) behaviour pinned ──
test('CASE 2b: a flip with the orders table dark merges into the next flat close (pinned, known-wrong)', () => {
  const { final: st } = pollSequence({}, [
    { nowMs: T('09:00:00'), isFlat: true, openSize: 0, orders: [], dark: true },      // baseline
    { nowMs: T('14:00:12'), isFlat: false, openSize: 6, orders: [], dark: true },     // long open, walk dark
    { nowMs: T('14:01:20'), isFlat: false, openSize: 6, orders: [], dark: true, balDelta: -40 }, // flip, unseen
    { nowMs: T('14:12:32'), isFlat: true, openSize: 0, orders: [], dark: true, balDelta: -10 },  // first flat sighting — held
    { nowMs: T('14:12:42'), isFlat: true, openSize: 0, orders: [], dark: true },      // confirming flat poll — books
  ]);
  // KNOWN-WRONG behaviour, pinned deliberately (see header): the count branch
  // cannot fire without the walk, so both legs merge into one trade.
  assert.equal(st.trades.length, 1, 'current code books one merged trade');
  assert.equal(st.trades[0].size, 6);
  assert.equal(st.trades[0].pnl, -50, 'combined P&L of both legs');
  assert.equal(st.trades[0].side, undefined, 'no walk detail — side stays missing');
  assert.equal(st.trades[0].at, T('14:12:32'), 'close stamped at first flat sighting');
});
