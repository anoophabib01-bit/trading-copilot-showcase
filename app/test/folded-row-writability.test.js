'use strict';
// ── folded-row-writability.test.js (2026-09-22) ───────────────────────────
// One definition of "this folded row can become a day row", shared by the
// reporter and the writer. They disagreed, and the disagreement was an
// every-poll retry loop that spammed the log the app is diagnosed from.

const test = require('node:test');
const assert = require('node:assert');
const feed = require('../tv-broker-feed');

const REAL = { size: 1, pnl: -145.0, at: 1000, entryPrice: 20000, exitPrice: 19999.2 };

test('a complete round trip is writable', () => {
  assert.equal(feed.isWritableFoldedTrade(REAL), true);
});

test('THE LOOP CASE: size present, pnl present, NO prices is not writable', () => {
  // This is the exact row that self-healed every poll forever:
  // {size 1, pnl -1.45} with entryPrice/exitPrice undefined.
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: -1.45, at: 1000 }), false);
});

test('a missing exit price alone is enough to refuse', () => {
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: -1.45, at: 1, entryPrice: 20000 }), false);
});

test('a missing entry price alone is enough to refuse', () => {
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: -1.45, at: 1, exitPrice: 19999 }), false);
});

test('a zero or negative size is refused', () => {
  assert.equal(feed.isWritableFoldedTrade({ size: 0, pnl: -1, at: 1, entryPrice: 1, exitPrice: 2 }), false);
  assert.equal(feed.isWritableFoldedTrade({ size: -1, pnl: -1, at: 1, entryPrice: 1, exitPrice: 2 }), false);
});

test('a row with no size at all is refused — the writer would refuse it too', () => {
  assert.equal(feed.isWritableFoldedTrade({ pnl: -1, at: 1, entryPrice: 1, exitPrice: 2 }), false);
});

test('unscoreable rows are still refused on the original grounds', () => {
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: NaN, at: 1, entryPrice: 1, exitPrice: 2 }), false);
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: -1, at: null, entryPrice: 1, exitPrice: 2 }), false);
  assert.equal(feed.isWritableFoldedTrade({ size: 1, pnl: -1, at: 1, entryPrice: 1, exitPrice: 2, pnlUnknown: true }), false);
  assert.equal(feed.isWritableFoldedTrade(null), false);
});

test('THE FIX: an unwritable row is never reported as MISSING', () => {
  // If it were, the self-heal would try to write it, be refused, and try again
  // on the next poll — which is the loop this change removes.
  const missing = feed.missingFromDayRows(
    [{ size: 1, pnl: -1.45, at: 5000 }],
    [],
    { commissionPerContractPerSide: 0.95 }
  );
  assert.deepEqual(missing, []);
});

test('a writable row that is genuinely absent from the record IS still reported', () => {
  // The fix must not silence real gaps — that would be worse than the loop.
  const missing = feed.missingFromDayRows([REAL], [], { commissionPerContractPerSide: 0.95 });
  assert.equal(missing.length, 1);
  assert.equal(missing[0], REAL);
});

test('a writable row already present in the record is not reported', () => {
  const rows = [{ t: 1000, x: 1000, pnl: -145.0, size: 1 }];
  const missing = feed.missingFromDayRows([REAL], rows, { commissionPerContractPerSide: 0.95 });
  assert.equal(missing.length, 0);
});
