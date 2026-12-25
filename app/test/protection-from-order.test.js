'use strict';
// ── protection-from-order.test.js (2026-09-23) ─────────────────────────────
// The app-side stop is the ONLY stop a machine-placed trade will ever have on
// this build, so the question this file answers is not "does the maths work" but
// "which position may inherit which order's levels". Every mismatch case is
// therefore a case that must return to the BAND, never to nothing: a null here
// means "use the rules.json band", and a bug that returned null the other way
// would leave a live position with no protection at all.

const test = require('node:test');
const assert = require('node:assert');

const pp = require('../position-protection');

// rules.json autoProtection.eval, as deployed.
const BAND = { stopLossUsd: 300, takeProfitUsd: 600, breakEvenAtUsd: 200, trailDistanceUsd: 120 };

// The order handleTradeConfirm actually recorded on 2026-09-22, reshaped as a
// C-ADX ticket would look: entry 30780, stop at the entry bar's low minus 3.
const ORDER = {
  side: 'buy', qty: 2, symbol: 'MNQ1!', requestId: 'auto-setup-abc',
  stopPrice: 30718, targetPrice: 30904,
};
const CTX = { side: 'LONG', symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 };

function levels(order, ctx, band) {
  return pp.levelsFromOrder(order === undefined ? ORDER : order, ctx === undefined ? CTX : ctx);
}
function resolved(order, ctx, band) {
  return pp.resolveProtectionLevels({ band: band || BAND, order: order === undefined ? ORDER : order,
    ctx: ctx === undefined ? CTX : ctx });
}

// ── 1. THE CASE THIS WAS BUILT FOR ─────────────────────────────────────────

test('a matched order gives the plan levels in dollars, not the fixed band', () => {
  const l = levels();
  assert.equal(l.stopLossUsd, 248, '62pt x $2 x 2 = $248');   // 30780-30718 = 62
  assert.equal(l.takeProfitUsd, 496, '124pt x $2 x 2 = $496'); // 30904-30780 = 124
  assert.equal(l.stopPrice, 30718);
  assert.equal(l.targetPrice, 30904);
  assert.equal(l.requestId, 'auto-setup-abc');
});

test('the composed levels for that order are the PLAN\'s, because the plan is tighter on both axes', () => {
  const r = resolved();
  assert.equal(r.source, 'order');
  assert.equal(r.orderMatched, true);
  assert.equal(r.stopLossUsd, 248, 'the band said 300; the plan risks 248 and the plan governs');
  assert.equal(r.takeProfitUsd, 496, 'the band said 600; the plan targets 496 and the plan governs');
});

test('a matched order now carries profit-floor values: breakEven=0, trail=band value', () => {
  const r = resolved();
  assert.equal(r.breakEvenAtUsd, 0, 'profit floor: once in profit, stop cannot fall below entry');
  assert.equal(r.trailDistanceUsd, 120, 'trail uses the band value so the stop rises with profit');
});

test('an UNMATCHED position keeps the band and its trail exactly as before', () => {
  const r = resolved(null);
  assert.equal(r.source, 'band');
  assert.equal(r.orderMatched, false);
  assert.equal(r.stopLossUsd, 300);
  assert.equal(r.takeProfitUsd, 600);
  assert.equal(r.breakEvenAtUsd, 200, 'his own trades keep the trailing stop they had');
  assert.equal(r.trailDistanceUsd, 120);
});

// ── 2. WHICH POSITION MAY INHERIT WHICH ORDER ──────────────────────────────

test('a different SYMBOL never matches', () => {
  assert.equal(levels(ORDER, { side: 'LONG', symbol: 'MGC1!', size: 2, entryPrice: 3900, pointValue: 10 }), null);
});

test('an OPPOSITE side never matches — a short must not inherit a long stop', () => {
  assert.equal(levels({ side: 'sell', qty: 2, symbol: 'MNQ1!', stopPrice: 30842, targetPrice: 30656 },
    { side: 'LONG', symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
});

test('the broker spells a position LONG and an order buy — they match', () => {
  // closingSideFor exists because this comparison once used a lowercase check
  // that was never true, and the guard alarmed while closing nothing for days.
  assert.notEqual(levels(ORDER, { side: 'LONG', symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
  assert.notEqual(levels(ORDER, { side: 'long', symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
  assert.notEqual(levels(ORDER, { side: 'BUY',  symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
});

test('the symbol compare is case-insensitive', () => {
  assert.notEqual(levels(ORDER, { side: 'LONG', symbol: 'mnq1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
});

test('an unreadable side on either end returns null rather than guessing', () => {
  assert.equal(levels(ORDER, { side: 'flat', symbol: 'MNQ1!', size: 2, entryPrice: 30780, pointValue: 2 }), null);
  assert.equal(levels({ side: 'x', qty: 2, symbol: 'MNQ1!', stopPrice: 30718, targetPrice: 30904 }, CTX), null);
});

// ── 3. FAIL TOWARD THE BAND, NEVER TOWARD NOTHING ──────────────────────────

test('every unreadable field returns null, which means the band still protects', () => {
  const bad = [
    { stopPrice: null }, { stopPrice: undefined }, { stopPrice: 0 }, { stopPrice: 'abc' },
    { targetPrice: null }, { targetPrice: 0 },
  ];
  for (const patch of bad) {
    const o = Object.assign({}, ORDER, patch);
    assert.equal(levels(o), null, JSON.stringify(patch) + ' should not produce levels');
    assert.equal(resolved(o).source, 'band', JSON.stringify(patch) + ' must fall back to the band');
    assert.equal(resolved(o).stopLossUsd, 300);
  }
});

test('an unreadable ENTRY or POINT VALUE or SIZE returns null', () => {
  for (const patch of [{ entryPrice: null }, { entryPrice: 0 }, { pointValue: null }, { pointValue: 0 }, { size: 0 }]) {
    const ctx = Object.assign({}, CTX, patch);
    assert.equal(levels(ORDER, ctx), null, JSON.stringify(patch));
  }
});

test('a stop level with the entry gives zero risk and returns null', () => {
  assert.equal(levels(Object.assign({}, ORDER, { stopPrice: 30780 })), null);
});

// ── 4. THE COMPOSITION RULE — NEVER LOOSER THAN THE BAND ───────────────────

test('a plan stop WIDER than the band is narrowed to the band, never widened past it', () => {
  // 100pt stop at 2c = $400, wider than the $300 band.
  const wide = Object.assign({}, ORDER, { stopPrice: 30680 });
  const r = resolved(wide);
  assert.equal(r.source, 'order');
  assert.equal(r.stopLossUsd, 300, 'the band is the account risk ceiling and wins');
  assert.ok(r.order.stopLossUsd === 400, 'the order figure is still reported for the record');
});

test('a plan TARGET wider than the band target is narrowed to the band', () => {
  const far = Object.assign({}, ORDER, { targetPrice: 31404 }); // 624pt = $2496
  const r = resolved(far);
  assert.equal(r.takeProfitUsd, 600, 'closing sooner can never cost money');
});

test('PROPERTY: the composed stop and target are never looser than the band, for any plan', () => {
  for (const entry of [20000, 30780, 45000]) {
    for (const stopPts of [1, 10, 25, 50, 62, 75, 100, 500]) {
      for (const targetPts of [1, 10, 50, 124, 250, 1000]) {
        const o = Object.assign({}, ORDER, { stopPrice: entry - stopPts * 0.25, targetPrice: entry + targetPts * 0.25 });
        const ctx = Object.assign({}, CTX, { entryPrice: entry });
        const r = pp.resolveProtectionLevels({ band: BAND, order: o, ctx: ctx });
        assert.ok(r.stopLossUsd <= BAND.stopLossUsd, 'stop ' + r.stopLossUsd + ' > band');
        assert.ok(r.takeProfitUsd <= BAND.takeProfitUsd, 'target ' + r.takeProfitUsd + ' > band');
      }
    }
  }
});

test('PROPERTY: when no order matches, the band passes through untouched', () => {
  for (const bad of [null, undefined, {}, { symbol: 'OTHER' }]) {
    const r = pp.resolveProtectionLevels({ band: BAND, order: bad, ctx: CTX });
    assert.equal(r.stopLossUsd, BAND.stopLossUsd);
    assert.equal(r.takeProfitUsd, BAND.takeProfitUsd);
    assert.equal(r.breakEvenAtUsd, BAND.breakEvenAtUsd);
    assert.equal(r.trailDistanceUsd, BAND.trailDistanceUsd);
  }
});

// ── 5. SIZE SCALING ────────────────────────────────────────────────────────

test('levels are PRICES, so the dollars scale with the size actually open', () => {
  const two = levels(ORDER, CTX);
  const three = levels(ORDER, Object.assign({}, CTX, { size: 3 }));
  assert.equal(two.stopLossUsd, 248);
  assert.equal(three.stopLossUsd, 372, '62pt x $2 x 3');
});

test('a partially filled order still protects the price the plan chose', () => {
  // The ticket asked for 2, the broker filled 1; the stop PRICE is unchanged and
  // the risk is simply half.
  const r = levels(Object.assign({}, ORDER, { qty: 2 }), Object.assign({}, CTX, { size: 1 }));
  assert.equal(r.stopPrice, 30718);
  assert.equal(r.stopLossUsd, 124);
});

// ── 6. IT COMPOSES WITH decide() ───────────────────────────────────────────

test('the composed levels drive decide(): a plan stop of 248 fires before the band 300', () => {
  const r = resolved();
  const ctx = { side: 'LONG', size: 2, entryPrice: 30780, pointValue: 2, stopLossUsd: r.stopLossUsd, takeProfitUsd: r.takeProfitUsd, enabled: true };
  // -247 stays open, -248 closes: the plan's stop, not the band's.
  assert.equal(pp.decide(Object.assign({}, ctx, { unrealisedUsd: -247 })).action, 'none');
  const closed = pp.decide(Object.assign({}, ctx, { unrealisedUsd: -248 }));
  assert.equal(closed.action, 'close');
  assert.match(closed.reason, /STOP/);
  // and it would NOT have closed at the band's -300 boundary, which is unreachable now
  assert.match(pp.decide(Object.assign({}, ctx, { unrealisedUsd: -248 })).reason, /-248/);
});

test('the plan target of 496 closes before the band target of 600', () => {
  const r = resolved();
  const ctx = { side: 'LONG', size: 2, stopLossUsd: r.stopLossUsd, takeProfitUsd: r.takeProfitUsd, enabled: true };
  assert.equal(pp.decide(Object.assign({}, ctx, { unrealisedUsd: 495 })).action, 'none');
  assert.equal(pp.decide(Object.assign({}, ctx, { unrealisedUsd: 496 })).action, 'close');
});

// ── 7. THE LIVE SYMBOL MISMATCH (2026-09-23) ───────────────────────────────
// Found by reading the LIVE position-protection log while Anoop was in a trade:
// the observed position symbol is "MNQZ6" and every order the app places is
// recorded against "CME_MINI:MNQ1!". An exact string comparison never matches, so
// the first unattended order would have been protected by the fixed band while
// its ticket said something else — and its R multiples would have measured levels
// the trade was never run to.

test('the front month and the continuous contract are the SAME instrument', () => {
  assert.equal(pp.sameInstrument('MNQZ6', 'CME_MINI:MNQ1!'), true, 'MNQZ6 vs CME_MINI:MNQ1! is the exact live pair');
  assert.equal(pp.sameInstrument('CME_MINI:MNQ1!', 'MNQZ6'), true, 'and it is symmetric');
  assert.equal(pp.sameInstrument('MNQM6', 'MNQ1!'), true);
  assert.equal(pp.sameInstrument('mnqz6', 'cme_mini:mnq1!'), true);
});

test('a matched ORDER now resolves real levels for a real position', () => {
  const order = { side: 'buy', qty: 2, symbol: 'CME_MINI:MNQ1!', requestId: 'auto-1', stopPrice: 30718, targetPrice: 30904 };
  const l = pp.levelsFromOrder(order, { side: 'LONG', symbol: 'MNQZ6', size: 2, entryPrice: 30780, pointValue: 2 });
  assert.ok(l, 'this is the case that would have returned null and silently used the band');
  assert.equal(l.stopLossUsd, 248);
  assert.equal(l.takeProfitUsd, 496);
});

test('MGC and MNQ never adopt each other, however the ticker is spelled', () => {
  assert.equal(pp.sameInstrument('MGCQ6', 'CME_MINI:MGC1!'), true);
  assert.equal(pp.sameInstrument('MNQZ6', 'MGCQ6'), false);
  assert.equal(pp.sameInstrument('CME_MINI:MNQ1!', 'MGCZ6'), false);
});

test('full-size GC is not micro MGC — the family table is order-sensitive', () => {
  assert.equal(pp.symbolFamily('MGCQ6'), 'MGC');
  assert.equal(pp.symbolFamily('GCZ6'), 'GC', 'MGC contains GC, so MGC must be tested first');
  assert.equal(pp.sameInstrument('MGCQ6', 'GCZ6'), false, 'a micro gold stop must never protect a full-size contract');
});

test('an unknown symbol falls back to an EXACT match, never to a wildcard', () => {
  assert.equal(pp.symbolFamily('XYZQ6'), null);
  assert.equal(pp.sameInstrument('XYZQ6', 'XYZQ6'), true, 'identical unknowns still match');
  assert.equal(pp.sameInstrument('XYZQ6', 'ABCZ6'), false);
  // The failure this guards: two unclassifiable symbols matching on a shared
  // null family, which would let any order protect any position.
  assert.equal(pp.sameInstrument('XYZQ6', 'MFEZ6'), false);
});

test('empty and missing symbols never match each other', () => {
  assert.equal(pp.sameInstrument('', ''), false);
  assert.equal(pp.sameInstrument(null, null), false);
  assert.equal(pp.sameInstrument(undefined, 'MNQZ6'), false);
  assert.equal(pp.symbolFamily(null), null);
});
