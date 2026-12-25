'use strict';
// X2 (MASTER-PLAN, 2026-11-18). The forex soak logged "reconciliation FAILED" 10 times on every desk start: the
// SELF-HEAL wrote the day's 11-12 missing trades one at a time and the reconciliation check ran after each write,
// comparing a half-written day with the broker's full-day figure. It RECOVERED after the last trade every time and
// the money matched MT5 to the cent, so the alarms were false, and an alarm that cries wolf hides a real mismatch.
// The check now runs once, on the last write of a heal batch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const body = (start, end) => { const a = src.indexOf(start); assert.ok(a >= 0, start + ' not found'); return src.slice(a, src.indexOf(end, a)); };

test('the reconciliation check is skipped while a self-heal batch is still writing', () => {
  const w = body('function writeLiveTradeToDayRecord(record) {', '\n}\n');
  assert.match(w, /if \(!_healBatchQuiet\) try \{\n\s*const _feed = tvBrokerFeedState/, 'reconcile guarded by the heal flag');
});

test('the self-heal quiets every write but the last, and always clears the flag', () => {
  const heal = body("console.warn('[day-record] SELF-HEAL: ' + missing.length", '// ── SELF-REPAIR, WITH EVIDENCE');
  assert.match(heal, /_healBatchQuiet = i < missing\.length - 1;/, 'all but the last write are quiet');
  assert.match(heal, /finally \{ _healBatchQuiet = false; \}/, 'the flag is cleared even if a write throws');
});

test('the flag starts off, so a normal live trade is always reconciled', () => {
  assert.match(src, /\nlet _healBatchQuiet = false;/);
});

// X3 (MASTER-PLAN, 2026-11-18): 84 of the soak's 134 warning lines were the TradingView panel tour saying, every
// cycle, that it is skipped in MetaTrader mode. A skip is the expected answer off TradingView, not a warning.
test('the panel tour stays quiet when the platform says it is skipped', () => {
  const tick = body('async function panelTourTick() {', '\n}\n');
  assert.match(tick, /\} else if \(!res\.skipped\) \{[^\n]*\n\s*console\.warn\('\[panel-tour\] no tabs were visited/);
});
