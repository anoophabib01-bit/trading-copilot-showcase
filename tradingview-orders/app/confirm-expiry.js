'use strict';
/* ── confirm-expiry.js — Item 3 (Odds/Risk/Sizing): the confirm-card expiry ─
 * A proposed ticket does not stay valid forever. It expires on EITHER of two
 * conditions (plan §5):
 *   1. 60 seconds pass (maxAgeMs) — the market has moved on.
 *   2. price moves away     (|currentPrice − proposedPrice| > maxMovePoints).
 *
 * Both are a freshness guard on the ONE confirm step: a stale "yes" must not
 * fire an order at a price the trader never saw. The caller (server) supplies
 * the proposed time/price and the live time/price; this module only decides.
 *
 * PURE. No disk, no clock, no globals.
 */

function finite(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Age check alone: has more than maxAgeMs elapsed since the ticket was proposed? */
function isTooOld(proposedAtMs, nowMs, maxAgeMs) {
  const a = finite(proposedAtMs);
  const b = finite(nowMs);
  const cap = finite(maxAgeMs);
  if (a === null || b === null || cap === null) return null; // cannot assess
  return b - a > cap;
}

/** Price-move check alone: has the price moved more than maxMovePoints? */
function movedTooFar(proposedPrice, currentPrice, maxMovePoints) {
  const p = finite(proposedPrice);
  const c = finite(currentPrice);
  const cap = finite(maxMovePoints);
  if (p === null || c === null || cap === null) return null; // cannot assess
  return Math.abs(c - p) > cap;
}

/**
 * @param {object} o
 *   proposedAtMs   — when the ticket was proposed (epoch ms)
 *   proposedPrice  — the price the ticket was priced at
 *   nowMs          — the current time
 *   currentPrice   — the current price
 *   maxAgeMs       — default 60000 (60s)
 *   maxMovePoints  — max price move before stale (points); null = skip the price check
 * @returns {{valid:boolean, reason:string|null, ageMs:number|null, movePoints:number|null}}
 */
function confirmStillValid(o) {
  const opts = o || {};
  const proposedAtMs = finite(opts.proposedAtMs);
  const proposedPrice = finite(opts.proposedPrice);
  const nowMs = finite(opts.nowMs);
  const currentPrice = finite(opts.currentPrice);
  const maxAgeMs = opts.maxAgeMs != null ? finite(opts.maxAgeMs) : 60000;
  const maxMovePoints = opts.maxMovePoints != null ? finite(opts.maxMovePoints) : null;

  if (proposedAtMs === null || nowMs === null) {
    return { valid: false, reason: 'cannot assess confirm freshness: missing proposed/now time', ageMs: null, movePoints: null };
  }

  const ageMs = nowMs - proposedAtMs;
  const tooOld = maxAgeMs !== null && ageMs > maxAgeMs;
  if (tooOld) {
    return { valid: false, reason: 'expired: confirm is ' + Math.round(ageMs / 1000) + 's old (max ' + Math.round(maxAgeMs / 1000) + 's)', ageMs, movePoints: null };
  }

  if (proposedPrice !== null && currentPrice !== null && maxMovePoints !== null) {
    const movePoints = Math.abs(currentPrice - proposedPrice);
    if (movePoints > maxMovePoints) {
      return { valid: false, reason: 'price moved away: ' + round2(movePoints) + 'pt vs ' + maxMovePoints + 'pt allowed', ageMs, movePoints: round2(movePoints) };
    }
  }

  return { valid: true, reason: null, ageMs, movePoints: (proposedPrice !== null && currentPrice !== null) ? round2(Math.abs(currentPrice - proposedPrice)) : null };
}

module.exports = { confirmStillValid, isTooOld, movedTooFar };
