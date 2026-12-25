'use strict';
// ── protection-alerts.test.js (2026-09-23) ─────────────────────────────────
// The alert prices must be the SAME levels position-protection enforces — a
// plan's own stop/target when one exists, the band converted at the position's
// entry otherwise — or the alert and the protection would disagree about where
// the stop is, which is worse than no alert.

const { test } = require('node:test');
const assert = require('node:assert');
const PA = require('../protection-alerts');

test('a machine-placed trade alerts at the PLAN levels, not the band', () => {
  const p = PA.alertPrices(
    { stopLossUsd: 300, takeProfitUsd: 600, order: { stopPrice: 31026.75, targetPrice: 31065.75 } },
    { side: 'LONG', entryPrice: 31039.75, pointValue: 2, size: 2 });
  assert.deepStrictEqual(p, { stop: 31026.75, target: 31065.75 });
});

test('a manual LONG converts the band at its own entry: 300/2/2 = 75 pts', () => {
  const p = PA.alertPrices(
    { stopLossUsd: 300, takeProfitUsd: 600 },
    { side: 'LONG', entryPrice: 31000, pointValue: 2, size: 2 });
  assert.deepStrictEqual(p, { stop: 30925, target: 31150 });
});

test('a manual SHORT mirrors the geometry', () => {
  const p = PA.alertPrices(
    { stopLossUsd: 300, takeProfitUsd: 600 },
    { side: 'SHORT', entryPrice: 31000, pointValue: 2, size: 2 });
  assert.deepStrictEqual(p, { stop: 31075, target: 30850 });
});

test('missing entry, point value, size or band numbers refuse rather than guess', () => {
  assert.strictEqual(PA.alertPrices({ stopLossUsd: 300, takeProfitUsd: 600 }, { side: 'LONG', entryPrice: null, pointValue: 2, size: 2 }), null);
  assert.strictEqual(PA.alertPrices({ stopLossUsd: 300, takeProfitUsd: 600 }, { side: 'LONG', entryPrice: 31000, pointValue: 2, size: 0 }), null);
  assert.strictEqual(PA.alertPrices({}, { side: 'LONG', entryPrice: 31000, pointValue: 2, size: 2 }), null);
  assert.strictEqual(PA.alertPrices({ stopLossUsd: 300, takeProfitUsd: 600 }, { side: 'SIDEWAYS', entryPrice: 31000, pointValue: 2, size: 2 }), null);
});

test('an inverted plan (stop on the wrong side) is refused, not alerted', () => {
  // A long whose "stop" is above its target is a malformed plan.
  const p = PA.alertPrices(
    { stopLossUsd: 300, takeProfitUsd: 600, order: { stopPrice: 31100, targetPrice: 31050 } },
    { side: 'LONG', entryPrice: 31075, pointValue: 2, size: 2 });
  assert.strictEqual(p, null);
});

test('zero and negative prices are refused', () => {
  const p = PA.alertPrices(
    { stopLossUsd: 300, takeProfitUsd: 600, order: { stopPrice: 0, targetPrice: 31050 } },
    { side: 'LONG', entryPrice: 31075, pointValue: 2, size: 2 });
  assert.strictEqual(p, null);
});
