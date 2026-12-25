'use strict';
// ── Holdout check for a parameter sweep (2026-11-20) ────────────────────────
// A sweep that tries eight settings and reports the best one has fitted that
// setting to the bars it searched. The best of eight looks good on those bars
// whether or not anything real is there. The only honest test is bars the
// search never saw: split the series in time, pick the best setting on the
// EARLIER part, then run that one setting once on the LATER part.
//
// The split is by time and never shuffled. Shuffling would let the search see
// the future, and a setting tuned on later bars cannot be tested on earlier ones.
// Pure.

const TRAIN_SHARE = 0.7;

/** Bars in time order -> { train, test }, the first `share` of them and the rest. */
function splitBars(bars, share) {
  const sorted = (Array.isArray(bars) ? bars : []).slice().sort((a, b) => a.time - b.time);
  const cut = Math.floor(sorted.length * (share || TRAIN_SHARE));
  return { train: sorted.slice(0, cut), test: sorted.slice(cut) };
}

/** The setting with the highest expectancy among those with at least minTrades filled, or null. */
function pickBest(rows, minTrades) {
  let best = null;
  for (const r of (Array.isArray(rows) ? rows : [])) {
    if (!r || !(r.filled >= minTrades) || !Number.isFinite(r.expectancyUsd)) continue;
    if (!best || r.expectancyUsd > best.expectancyUsd) best = r;
  }
  return best;
}

/**
 * What the unseen bars say about the setting picked on the earlier ones.
 *   NOTHING TO TEST  no setting had enough trades on the earlier part
 *   TOO FEW TRADES   the unseen part filled fewer than minTrades: no verdict either way
 *   HELD             it paid on the unseen part as well
 *   DID NOT HOLD     it paid where it was picked and lost where it was not
 */
function holdoutVerdict(trainBest, test, minTrades) {
  if (!trainBest) return 'NOTHING TO TEST';
  if (!test || !(test.filled >= minTrades) || !Number.isFinite(test.expectancyUsd)) return 'TOO FEW TRADES';
  return test.expectancyUsd > 0 ? 'HELD' : 'DID NOT HOLD';
}

module.exports = { splitBars, pickBest, holdoutVerdict, TRAIN_SHARE };
