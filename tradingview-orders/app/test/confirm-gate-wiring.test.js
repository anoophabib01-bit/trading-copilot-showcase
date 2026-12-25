'use strict';
// ── confirm-gate-wiring.test.js (2026-10-29) ────────────────────────────────
// Pins the Item 3 gate at the SOURCE level (same pattern as cycle-coach-wiring
// and oversize-wiring): the nine-check BLOCK is enforced at handleTradeConfirm
// and FAILS CLOSED on a risk-check error, and the confirm-expiry guard carries
// the live price and the per-instrument maxMovePoints threshold.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('C1: a risk-check error at the gate rejects (fail-closed), never swallows', () => {
  assert.ok(srv.includes('fail-closed'), 'the risk-check error path is not fail-closed');
  assert.ok(srv.includes("rejectTicket(ws, requestId, 'risk check could not be evaluated"), 'fail-closed path does not reject the ticket');
  const i = srv.indexOf('fail-closed');
  const block = srv.slice(i, i + 220);
  assert.ok(block.includes('return'), 'fail-closed path does not return');
});

test('C1: the nine-check BLOCK is enforced at the gate, not display-only', () => {
  assert.ok(srv.includes('RISK-CHECK BLOCKED'), 'the BLOCK verdict is not enforced at handleTradeConfirm');
});

test('C2: confirm-expiry at the gate uses the live price + per-instrument maxMovePoints', () => {
  assert.ok(srv.includes('confirmStillValid'), 'confirm-expiry is not wired into the gate');
  assert.ok(srv.includes('currentPrice: lastPrice'), 'price-move guard does not use the live price');
  assert.ok(srv.includes('maxMovePoints: _maxMove'), 'price-move guard has no threshold');
  assert.ok(srv.includes('rules.confirmGate'), 'maxMovePoints is not read from rules.confirmGate');
});

test('C2: the proposal stamp is the ENTRY the trader saw (not a quote)', () => {
  assert.ok(srv.includes('result.proposedPrice = result.entry'), 'proposal price is not the ticket entry');
});
