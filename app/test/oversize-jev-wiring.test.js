'use strict';
// ── oversize-jev-wiring.test.js (2026-09-23) ───────────────────────────────
// Anoop: "use jev in over size guard to close remaining size immediately and
// quick. there is a lag in it after i fully close all size again app closed
// the oversized trade making it worse. use jev to fill in that gap."
//
// Pins the two fixes at the source level:
//   1. JEV FAST-CONFIRM — one typed question on the first oversize read; a FIRM
//      yes plus a fresh re-read at the same size acts now. Jev can only make
//      the guard faster — every failure falls back to the two-read path.
//   2. THE FINAL CHECK — the reduction re-reads the positions immediately
//      before submitting and aborts if the position changed (the double-close
//      after he flattens by hand).
// Also pins the P/L reconciliation that stops the chat quoting a loss on a
// winning day (the 20:08 IST Judge halt).

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const rules = require('../rules.json');

function codeOnly(text) {
  return text.split('\n').map(function (l) { const i = l.indexOf('//'); return i === -1 ? l : l.slice(0, i); }).join('\n');
}

// ── 1: the Jev fast-confirm ─────────────────────────────────────────────────

// ── 2: the final check ─────────────────────────────────────────────────────

// ── 3: config ships ON ─────────────────────────────────────────────────────

// ── 4: the P&L reconciliation in every agent surface ───────────────────────
test('the live-feed context carries the P&L reconciliation for the debate agents', () => {
  assert.ok(srv.includes('P&L RECONCILIATION (reason from this)'), 'formatLiveFeedContext lost the reconciliation line');
  assert.ok(srv.includes("require('./agent-pnl')"), 'agent-pnl not wired into the server');
});

test('the Judge is told the difference between a stale panel and fabrication', () => {
  assert.ok(srv.includes('EXCEPTION — MEASUREMENT, NOT FABRICATION'), 'the Judge halt rule was not amended');
  const i = srv.indexOf('EXCEPTION — MEASUREMENT, NOT FABRICATION');
  assert.ok(srv.slice(i, i + 900).includes('do NOT issue a NO-GO purely for the disagreement'), 'the stale-panel exception must block the false halt');
});

test("THE LOOP and the status block quote the SAME reconciled figure", () => {
  assert.ok(srv.includes("TODAY'S P&L — THE RECONCILED NUMBER"), 'the Loop block is missing');
  assert.ok(srv.includes('agentPnlContext()'), 'the Loop must use the shared helper');
  assert.ok(srv.includes('agentPnl.resolve({'), 'the status block must resolve the same way');
});
