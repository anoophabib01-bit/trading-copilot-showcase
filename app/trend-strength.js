'use strict';
// Moved verbatim out of server.js on 2026-11-12 (Connector 1.0 Phase 4) so the PO3 bias read can be
// run outside the server: app/connector-signals.js builds the Connector's test vectors and parity
// reference from it, the same reason detectors.js and amd-phase.js were extracted. Logic unchanged.

// ── Trend STRENGTH classifier (added 2026-07-28, Anoop) ─────────────────────
// Anoop asked for all three ways of reading strength combined, not any one
// alone:
//   1. Structure — bar-over-bar HH/HL vs LL/LH vote, continuous version of
//      classifyTrendFromBars() above (that one only returns a hard
//      bullish/bearish/unclear cutoff; this scores -1..+1).
//   2. Body-vs-range — how much of the MOST RECENT bar's total range is real
//      body (close-open) vs wicks. A big one-directional body = conviction;
//      a small body with long wicks both ways = indecision.
//   3. Slope — linear-regression slope of closes across the available bars
//      (market_multi_tf only ever returns 5), normalized by average price
//      so it's comparable regardless of instrument/price level.
// Each signal scores -1 (bear) to +1 (bull). Direction comes from the sign
// of their average; strength (STRONG/WEAK/NEUTRAL) comes from how large the
// average is AND how many of the 3 actually agree with that direction — all
// 3 agreeing with a large average is STRONG, 2/3 is WEAK, a wash is NEUTRAL.
// This is a mechanical approximation like get4HTrend() above (only 5 bars
// available), not a substitute for reading the chart yourself on a
// borderline call — same caveat applies, now with a visible strength grade
// instead of a false-confident binary.
// HYSTERESIS BANDS (2026-09-05, Anoop: chatter must not interrupt him
// mid-session). Without these, direction is a bare threshold at +/-0.1, so a
// score hovering at 0.099 <-> 0.101 flips BULLISH/NEUTRAL on every 90s read.
// Three bands, not one:
//   ENTER   — from NEUTRAL into a direction. Unchanged at 0.10, so nothing
//             about how a bias is FIRST acquired has changed.
//   HOLD    — once in a direction, keep it until |avg| decays below this.
//             Lower than ENTER: that gap IS the hysteresis.
//   REVERSE — a direct BULLISH->BEARISH flip (skipping neutral) needs a
//             bigger move than acquiring from neutral does, because a
//             straight reversal is the rarer and more consequential claim.
// prevDirection is passed by the CALLER, which is what keeps this function
// pure — same bars + same prev always give the same answer, so it stays
// testable. Callers that pass nothing (po3TrendRead) get the old stateless
// behaviour EXACTLY, deliberately: the PO3 bias gate was not part of this ask.
const TREND_ENTER = 0.10;
const TREND_HOLD = 0.05;
const TREND_REVERSE = 0.15;

function classifyTrendStrength(bars, prevDirection) {
  if (!bars || bars.length < 3) return { direction: 'unclear', label: 'NEUTRAL', score: 0, detail: null };

  // UPGRADED 2026-07-28 (Anoop): was computed off market_multi_tf's fixed
  // 5-bar window — five daily candles is one week, too thin to call a
  // "Daily bias" honestly. Now fed 60 bars via getFullBars(). (Since
  // 2026-09-05 the HTF leg this feeds is 4H, not Daily — 60 bars is ~10
  // trading days of 4H instead of ~3 months of Daily.) Two real
  // consequences of the deeper history:
  //   a) STRUCTURE is now true swing-pivot structure (higher-highs and
  //      higher-lows between actual pivots, via the same 5-bar pivot
  //      definition getSwingLevels() uses) instead of a bar-over-bar vote.
  //      A bar-over-bar vote is noise at this depth; pivots are what your
  //      Playbook A/C actually describe ("HH-HL pattern" / "LL-LH pattern").
  //   b) The last bar is usually STILL FORMING (true whenever the market is
  //      open), so its body is incomplete and misleading. Body and slope now
  //      read the last CLOSED bar — same assumption getPDHPDL() already makes.
  const closedBars = bars.length >= 2 ? bars.slice(0, -1) : bars;
  // Require real depth. Below this the grade is noise dressed as a reading —
  // caught in testing: 4 bars produced the same confident label as 60.
  if (closedBars.length < 10) return { direction: 'unclear', label: 'NEUTRAL', score: 0, detail: null, thin: true };

  // 1. STRUCTURE — swing pivots (higher-highs/higher-lows between pivots).
  // BUG FOUND IN TESTING (2026-07-28): a clean monotonic trend produces ZERO
  // pivots — in a steady rise no bar is the max of a 5-bar window centred on
  // it (the max always sits at the window's right edge). So the strongest
  // possible trend scored structure = 0, exactly backwards. Fall back to a
  // bar-over-bar HH/HL vote whenever there aren't enough pivots to compare;
  // that method is weak on choppy data (which is why pivots are preferred)
  // but it is accurate precisely in the smooth-trend case pivots miss.
  const pivotHighs = [], pivotLows = [];
  for (let i = 2; i < closedBars.length - 2; i++) {
    const w = closedBars.slice(i - 2, i + 3);
    if (closedBars[i].high === Math.max(...w.map(b => b.high))) pivotHighs.push(closedBars[i].high);
    if (closedBars[i].low === Math.min(...w.map(b => b.low))) pivotLows.push(closedBars[i].low);
  }
  let structureScore = 0, structureMethod = 'pivots';
  const recentH = pivotHighs.slice(-3), recentL = pivotLows.slice(-3);
  if (recentH.length >= 2 && recentL.length >= 2) {
    let up = 0, down = 0, tot = 0;
    for (let i = 1; i < recentH.length; i++) { tot++; if (recentH[i] > recentH[i - 1]) up++; else if (recentH[i] < recentH[i - 1]) down++; }
    for (let i = 1; i < recentL.length; i++) { tot++; if (recentL[i] > recentL[i - 1]) up++; else if (recentL[i] < recentL[i - 1]) down++; }
    structureScore = tot ? (up - down) / tot : 0;
  } else {
    structureMethod = 'bar-over-bar';
    const w = closedBars.slice(-20);
    let hh = 0, hl = 0, lh = 0, ll = 0;
    for (let i = 1; i < w.length; i++) {
      if (w[i].high > w[i - 1].high) hh++; else if (w[i].high < w[i - 1].high) lh++;
      if (w[i].low > w[i - 1].low) hl++; else if (w[i].low < w[i - 1].low) ll++;
    }
    const n = w.length - 1;
    structureScore = n ? ((hh + hl) - (lh + ll)) / (2 * n) : 0;
  }

  // 2. BODY vs RANGE — last CLOSED bar only.
  const last = closedBars[closedBars.length - 1];
  const range = Math.max(last.high - last.low, 0.01);
  const bodyScore = Math.max(-1, Math.min(1, (last.close - last.open) / range));

  // 3. SLOPE — linear regression over the last SLOPE_WINDOW closed bars.
  // Windowed deliberately: regressing all 60 would measure last quarter's
  // drift, not the trend you're about to trade into.
  // 2026-09-05 (Anoop): 20 -> 10, to make the bias more responsive to recent
  // price. On the 4H leg that is ~1.7 trading days of lookback instead of
  // ~3.3. Expect the grade to flip more often; that is the point, but it also
  // means a single sharp 4H push now moves a third of the composite score.
  // NOTE: the structure FALLBACK below still uses its own 20-bar window —
  // these are two different windows and were never coupled.
  const SLOPE_WINDOW = 10;
  const window = closedBars.slice(-SLOPE_WINDOW);
  const closes = window.map(b => b.close);
  const avgClose = (closes.reduce((a, b) => a + b, 0) / closes.length) || 1;
  const xs = closes.map((_, i) => i);
  const xBar = xs.reduce((a, b) => a + b, 0) / xs.length;
  let num = 0, den = 0;
  for (let i = 0; i < closes.length; i++) { num += (xs[i] - xBar) * (closes[i] - avgClose); den += (xs[i] - xBar) ** 2; }
  const slopePerBar = den ? num / den : 0;
  // 0.15%-per-bar drift reads as full-strength (+/-1). UNTUNED — this number
  // is a guess, not derived from Anoop's data. Watch it against your own read
  // for a few sessions and adjust if it says STRONG when your eye says WEAK.
  const slopeScore = Math.max(-1, Math.min(1, (slopePerBar / avgClose) / 0.0015));

  const round2 = (v) => Math.round(v * 100) / 100;
  const scores = [structureScore, bodyScore, slopeScore];
  const avg = scores.reduce((a, b) => a + b, 0) / 3;
  // Direction with hysteresis. prev === undefined/null reproduces the old
  // bare +/-0.10 threshold exactly.
  const prev = (prevDirection === 'bullish' || prevDirection === 'bearish') ? prevDirection : null;
  let direction;
  if (!prev) {
    direction = avg > TREND_ENTER ? 'bullish' : avg < -TREND_ENTER ? 'bearish' : 'unclear';
  } else if (prev === 'bullish') {
    if (avg < -TREND_REVERSE) direction = 'bearish';        // straight reversal — needs the wide band
    else if (avg > TREND_HOLD) direction = 'bullish';        // still bullish enough to hold
    else direction = 'unclear';                              // decayed out
  } else {
    if (avg > TREND_REVERSE) direction = 'bullish';
    else if (avg < -TREND_HOLD) direction = 'bearish';
    else direction = 'unclear';
  }
  const agree = direction === 'unclear' ? 0 : scores.filter(s => (direction === 'bullish' ? s > 0.05 : s < -0.05)).length;

  let strength;
  if (direction === 'unclear') strength = 'NEUTRAL';
  else if (agree === 3 && Math.abs(avg) >= 0.45) strength = 'STRONG';
  else if (agree >= 2) strength = 'WEAK';
  else strength = 'NEUTRAL';

  // BUG FOUND IN TESTING: this produced the nonsense label "NEUTRAL BEAR"
  // when a direction was computed but the signals didn't agree enough to
  // call it. If strength lands on NEUTRAL the honest answer is NEUTRAL, with
  // no direction attached — that's the whole point of the neutral bucket.
  const label = (direction === 'unclear' || strength === 'NEUTRAL')
    ? 'NEUTRAL'
    : `${strength} ${direction === 'bullish' ? 'BULL' : 'BEAR'}`;
  return {
    direction: strength === 'NEUTRAL' ? 'unclear' : direction,
    label, score: round2(avg),
    detail: { structureScore: round2(structureScore), structureMethod, bodyScore: round2(bodyScore), slopeScore: round2(slopeScore), agree, prevDirection: prev, held: !!(prev && direction === prev && Math.abs(avg) <= TREND_ENTER) }
  };
}

module.exports = { classifyTrendStrength, TREND_ENTER, TREND_HOLD, TREND_REVERSE };
