'use strict';
/* ── watcher-liveness.js — is this watcher stale, or has it simply not run yet? ──
 * (2026-09-22)
 *
 * WHY THIS EXISTS
 * server.js's liveness watch asks one question — 'has this running watcher
 * completed a check within 3x its own interval?' — and answered it with:
 *
 *   const last = mon.lastCheck ? new Date(mon.lastCheck).getTime() : 0;
 *   const stale = Date.now() - last > 3 * e.intervalMs;
 *
 * When a watcher has not yet completed its FIRST check, lastCheck is undefined,
 * so last becomes 0 and Date.now() - 0 is the EPOCH: about 1.79e12 ms. Every
 * boot therefore declared every watcher that had not had its first turn STALE,
 * restarted it for no reason, and logged the line this was found by:
 *
 *   [watcher-liveness] po3 stale (no check in ~1790077056s, limit 180s)
 *
 * 1790077056 seconds is 56 years.
 *
 * ── THE DOCTRINE THIS ENCODES ──────────────────────────────────────────────
 * A missing timestamp is ABSENCE OF EVIDENCE, and in this repo absence of
 * evidence is never allowed to read as the dangerous case — the same rule as
 * autonomy-modes.strictNumber refusing to read a missing risk figure as $0, and
 * oversize-guard treating an unreadable size as unknown rather than zero.
 *
 * But 'never checked' must still be catchable, because a monitor that silently
 * stops recording checks is exactly what this watch exists to find. So a missing
 * timestamp gets a BOUNDED GRACE of its own 3-interval budget: it is not stale
 * on the tick before it has run, and it IS stale if it never runs at all.
 *
 * PURE. No clock of its own — 'now' is passed in. Unit-tested.
 */

/**
 * @param {object} input
 *   lastCheck    the monitor's lastCheck value (ISO string, ms number, or falsy)
 *   firstSeenMs  when this watch first saw the monitor with no check recorded
 *   nowMs        the current time
 *   intervalMs   the monitor's own poll interval
 * @returns {{stale:boolean, ageMs:number, measured:boolean, firstSeenMs:number|null}}
 *   measured:false means the age is 'time since we started waiting', not 'time
 *   since a check' — the caller must never present the two as the same thing.
 */
function livenessVerdict(input) {
  const i = input || {};
  const nowMs = Number.isFinite(i.nowMs) ? i.nowMs : Date.now();
  const intervalMs = Number.isFinite(i.intervalMs) && i.intervalMs > 0 ? i.intervalMs : null;
  const budgetMs = intervalMs == null ? null : 3 * intervalMs;

  const lastMs = i.lastCheck ? new Date(i.lastCheck).getTime() : NaN;
  if (Number.isFinite(lastMs)) {
    const ageMs = nowMs - lastMs;
    return {
      // A missing interval yields no staleness claim at all, rather than a
      // wrong one. A negative age (clock skew putting the check in the future)
      // is not staleness either.
      stale: budgetMs != null && ageMs > budgetMs,
      ageMs: ageMs,
      measured: true,
      firstSeenMs: null,
    };
  }

  const seen = Number.isFinite(i.firstSeenMs) ? i.firstSeenMs : nowMs;
  const ageMs = nowMs - seen;
  return {
    stale: budgetMs != null && ageMs > budgetMs,
    ageMs: ageMs,
    measured: false,
    firstSeenMs: seen,
  };
}

/** A line a human can act on, with no invented number in it. Pure. */
function describeVerdict(id, v, intervalMs) {
  const limitS = Number.isFinite(intervalMs) ? Math.round(3 * intervalMs / 1000) : null;
  if (v && v.measured) {
    return id + ' stale (no check in ~' + Math.round(v.ageMs / 1000) + 's, limit ' + limitS + 's)';
  }
  return id + ' has never completed a check after ~' + Math.round((v ? v.ageMs : 0) / 1000)
    + 's of waiting (limit ' + limitS + 's)';
}

module.exports = { livenessVerdict, describeVerdict };