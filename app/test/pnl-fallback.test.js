'use strict';
// ── pnl-fallback.test.js (2026-09-23) ──────────────────────────────────────
// This morning the positions table went stale (G28) and readUnrealisedPnl
// returned null, so position-protection went BLIND while the account summary —
// a second TradingView reading of the same broker — was still answering in the
// same poll. The fallback wires that second reading in, freshness-gated so a
// stale summary can never masquerade as the live P&L.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function body() {
  const start = src.indexOf('function readUnrealisedPnl(');
  assert.ok(start > 0, 'readUnrealisedPnl is gone');
  const end = src.indexOf('// 2026-09-04 (Claude review)', start);
  assert.ok(end > start, 'could not find the end of readUnrealisedPnl');
  return src.slice(start, end);
}

test('the positions-table sum is tried FIRST and returned when readable', () => {
  const b = body();
  assert.ok(b.includes("if (total != null) return total;"), 'the precise figure must win');
});

test('an unreadable table falls back to the account-summary Open P&L', () => {
  const b = body();
  assert.ok(b.includes('lastKnownOpenPnl'), 'the summary must be the second source');
  assert.ok(b.includes('return Number(lastKnownOpenPnl);'), 'and it must be returned as a number');
});

test('the fallback is FRESHNESS-GATED — a stale summary is worse than blind', () => {
  const b = body();
  assert.ok(b.includes('SUMMARY_PNL_FALLBACK_MAX_AGE_MS'), 'the age window must exist');
  assert.ok(b.includes('Date.now() - lastKnownOpenPnlAt < SUMMARY_PNL_FALLBACK_MAX_AGE_MS'),
    'a summary that stopped answering must age out');
});

test('both sources unreadable still returns null — blind and alarmed, never guessed', () => {
  const b = body();
  // the slice ends with the fallback's honest null, then the function's closing brace
  assert.ok(b.includes('return null;'), 'the function must still end in an honest null');
  assert.ok(b.trim().endsWith('}'), 'and the fallback is the last thing before the closing brace');
});

test('the summary stamp is refreshed on EVERY account poll, success or failure', () => {
  const i = src.indexOf('lastKnownOpenPnl = (brokerPnl');
  assert.ok(i > 0, 'the summary assignment is gone');
  const block = src.slice(i, i + 500);
  assert.ok(block.includes('lastKnownOpenPnlAt = Date.now();'),
    'the timestamp must be stamped even when the read failed — that is what makes it age out');
});
