'use strict';
// Is a day locked against the live fold? (2026-09-25 CSV-LOCK guard, narrowed 2026-11-24)
//
// A day reconciled from the broker's official CSV export is the authoritative "locked" number: the live fold
// re-deriving it from the panel is what double-counted phantom fills and corrupted the Journal on 2026-09-25.
// The guard tested `pnlBasis === 'gross' || source ~ /csv/`. Sync with NinjaTrader (importRowsIntoSlot, source
// 'nt-journal') came later and shares the CSV import's row shape, so its rows carry pnlBasis 'gross' as well.
// The automatic sync (every 60 s, trips settled 10 min) therefore locked the trading day the first time it filled a
// trade, and from then on every live close was refused ("SELF-HEAL could not write a trade"): on 24 Nov the desk's
// Today panel showed +$232 over 6 trades while the account was -$263 over 8 (R8, habib22). The live writer and the
// sync were meant to share the day: mergeTradeRow matches the same trade on its flat event and merges the two rows.
//
// Locked: a row from a CSV import (source names csv), or a legacy gross row with no source (CSV rows before the
// source field). Not locked: rows from Sync with NinjaTrader ('nt-journal') or any other named, non-CSV source.
function csvLocked(rows) {
  return (Array.isArray(rows) ? rows : []).some((r) => {
    if (!r) return false;
    const src = r.source == null ? '' : String(r.source);
    if (/csv/i.test(src)) return true;
    return r.pnlBasis === 'gross' && !src;
  });
}

module.exports = { csvLocked };
