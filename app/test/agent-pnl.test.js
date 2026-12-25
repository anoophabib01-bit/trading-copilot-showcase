'use strict';
// ── agent-pnl.test.js (2026-09-23) ─────────────────────────────────────────
// The one-day-P&L decision every agent context shares. Pins the precedence and
// the 2026-09-23 incident shape: a stale broker panel reading -$69.70 on a day
// the rows and the balance move prove was +$744.60.

const { test } = require('node:test');
const assert = require('node:assert');
const P = require('../agent-pnl');

test('day rows win over everything — they match the balance move the panel cannot fake', () => {
  const r = P.resolve({ brokerTotalPnl: -69.7, brokerSummaryStale: false, foldDayPnl: 509.6, dayRowsNet: 744.6, dayRowsN: 12 });
  assert.strictEqual(r.value, 744.6);
  assert.strictEqual(r.source, 'day-rows');
});

test('a STALE broker panel never wins, even when it has a number', () => {
  const r = P.resolve({ brokerTotalPnl: -69.7, brokerSummaryStale: true, foldDayPnl: 509.6, dayRowsNet: null, dayRowsN: 0 });
  assert.strictEqual(r.value, 509.6, 'the fold wins over a stale panel');
  assert.strictEqual(r.source, 'feed-fold');
  assert.strictEqual(r.stale, true);
});

test('a fresh broker figure is used only when nothing better exists', () => {
  const r = P.resolve({ brokerTotalPnl: 55.2, brokerSummaryStale: false, foldDayPnl: null, dayRowsNet: null, dayRowsN: 0, ledgerTodayNet: null });
  assert.strictEqual(r.value, 55.2);
  assert.strictEqual(r.source, 'broker');
  assert.strictEqual(r.disagreement, null);
});

test('the ledger is the fallback below the fold', () => {
  const r = P.resolve({ brokerTotalPnl: null, foldDayPnl: null, dayRowsNet: null, dayRowsN: 0, ledgerTodayNet: 381.7 });
  assert.strictEqual(r.value, 381.7);
  assert.strictEqual(r.source, 'ledger');
});

test('a disagreement over $50 is NAMED, with both figures and the instruction', () => {
  const r = P.resolve({ brokerTotalPnl: -69.7, brokerSummaryStale: true, foldDayPnl: 509.6, dayRowsNet: 744.6, dayRowsN: 12 });
  assert.ok(r.disagreement.includes('-$69.70'));
  assert.ok(r.disagreement.includes('+$744.60'));
  assert.ok(r.note.includes('State BOTH figures once'));
  assert.ok(r.note.includes('never call the day a win or a loss'));
});

test('agreement stays quiet — no reconciliation noise when the numbers match', () => {
  const r = P.resolve({ brokerTotalPnl: 744.6, brokerSummaryStale: false, dayRowsNet: 744.6, dayRowsN: 12 });
  assert.strictEqual(r.disagreement, null);
  assert.ok(r.note.includes('agree'));
});

test('a stale panel with no other source refuses to invent a day P&L', () => {
  const r = P.resolve({ brokerTotalPnl: -69.7, brokerSummaryStale: true });
  assert.strictEqual(r.value, null);
  assert.ok(r.note.includes('do not state a day P&L'));
});

test('nothing at all means NO figure, honestly stated', () => {
  const r = P.resolve({});
  assert.strictEqual(r.value, null);
  assert.ok(P.line({}).includes('do not state a day P&L'));
});

test('the context line carries the figure, the source and the disagreement rule', () => {
  const l = P.line({ brokerTotalPnl: -69.7, brokerSummaryStale: true, dayRowsNet: 744.6, dayRowsN: 12 });
  assert.ok(l.includes('+$744.60'));
  assert.ok(l.includes('day-rows'));
  assert.ok(l.includes('P&L SOURCES DISAGREE'));
});

test('fmt signs both directions and never shows a non-number', () => {
  assert.strictEqual(P.fmt(744.6), '+$744.60');
  assert.strictEqual(P.fmt(-69.7), '-$69.70');
  assert.strictEqual(P.fmt('x'), null);
});
