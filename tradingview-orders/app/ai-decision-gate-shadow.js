'use strict';
/* ── ai-decision-gate-shadow.js — the gate, watching, refusing nothing ───────
 *
 * 2026-10-01, P2 of the architecture review. `ai-decision-gate.js` was built,
 * tested, and wired to nothing. An AI gate in front of entries is exactly the
 * kind of component that should be either live or gone and never dormant — but
 * switching it straight on would be a behaviour change on a live-money account
 * with no evidence behind it. This module is the third option the rest of this
 * app already uses (`autonomy-modes.js`'s ladder): run it in SHADOW, record
 * what it would have done, and let it earn promotion from its own record.
 *
 * ── THE THREE RULES OF THIS SHADOW, AND WHY EACH IS NON-NEGOTIABLE ──────────
 *
 * 1. IT CANNOT CHANGE A DECISION. `observe()` returns a record. It has no
 *    return value any caller can act on, no throw path (every caller wraps it,
 *    but it also never throws on its own), and it is invoked AFTER the gateway
 *    has already decided. A shadow that can alter an outcome is not a shadow.
 *
 * 2. NO PROVIDER CALL IN THE ORDER PATH. The obvious shadow — "ask the model
 *    and log the answer" — puts a network round trip in front of a live order.
 *    Even fire-and-forget, it adds a failure surface to the one code path that
 *    must not grow one. So this shadow records the DECISION-TIME STATE instead,
 *    which is the only part that cannot be reconstructed later. Scoring is an
 *    offline replay against the state, run whenever you like, against outcomes
 *    that by then exist. A gate scored on state captured at fire time is
 *    honest; a gate scored on state refetched afterwards is a backtest that
 *    flatters itself, which is the thing `assertNoLookahead` exists to stop.
 *
 * 3. EXITS ARE NOT EVEN OBSERVED. `bypassesGate()` is consulted first, exactly
 *    as the live gate would, and a bypassed order produces no record at all.
 *    Not because recording would hurt, but because the shadow's ledger is the
 *    evidence that decides promotion — and a ledger containing exits would be
 *    evidence about a gate nobody is proposing to build.
 *
 * PURE. Builds a record. Writes nothing; see ai-decision-gate-shadow-store.js.
 */

const gate = require('./ai-decision-gate');

const MODE = Object.freeze({ OFF: 'off', SHADOW: 'shadow' });

/**
 * Should the shadow look at this order at all?
 *
 * Returns the reason it declined, rather than a bare false, because "the shadow
 * recorded nothing today" and "the shadow is off" are different facts and a
 * surface that cannot tell them apart will eventually report the first as the
 * second.
 */
function shouldObserve(intent, settings) {
  const cfg = settings || {};
  if (cfg.mode !== MODE.SHADOW) {
    return { observe: false, reason: 'shadow mode is off', skipped: 'disabled' };
  }
  const i = intent || {};
  const bypass = gate.bypassesGate(i.kind, { isExit: i.isExit === true, sizeDelta: i.sizeDelta });
  if (bypass.bypass) {
    return { observe: false, reason: bypass.reason, skipped: 'exit-side' };
  }
  return { observe: true, reason: 'entry — observed', skipped: null };
}

/**
 * Build the shadow record for one entry.
 *
 * @param {object} intent  the gateway's intent {kind, side, qty, symbol}
 * @param {object} ctx     decision-time context (strategy/exposure/budget), the
 *                         same shape ai-decision-gate.buildState() consumes
 * @param {object} gatewayDecision  what order-gateway.decideOrder() returned
 * @param {object} settings {mode, floor, requireBoth}
 * @returns {object|null}  the record to append, or null when not observing
 */
function observe(intent, ctx, gatewayDecision, settings) {
  const should = shouldObserve(intent, settings);
  if (!should.observe) return null;

  const cfg = settings || {};
  const at = cfg.nowMs != null ? Number(cfg.nowMs) : Date.now();
  const state = gate.buildState(
    {
      symbol: (intent || {}).symbol,
      side: (intent || {}).side,
      quantity: (intent || {}).qty,
      entry: (ctx || {}).entry,
      stop: (ctx || {}).stop,
      target: (ctx || {}).target,
    },
    Object.assign({ assembledAt: new Date(at).toISOString() }, ctx || {})
  );

  // Run the one check that is deterministic and costs nothing. A lookahead
  // violation here is a bug in the CALLER's context, not in the gate, and it is
  // worth knowing before anyone proposes promoting this to live.
  const lookahead = gate.assertNoLookahead(state, at);

  const gw = gatewayDecision || {};
  return {
    at: new Date(at).toISOString(),
    mode: MODE.SHADOW,
    // What actually happened, so the ledger is self-contained: a record that
    // needs a second file joined to it to mean anything gets joined wrongly.
    gateway: {
      allowed: gw.allowed === true,
      reason: gw.reason || null,
      kind: gw.kind || String((intent || {}).kind || 'open').toLowerCase(),
    },
    order: state.order,
    state: { strategy: state.strategy, exposure: state.exposure, budget: state.budget },
    lookahead: { ok: lookahead.ok, violations: lookahead.violations },
    questions: Object.keys(gate.buildQuestions(null, { checks: cfg.checks })),
    floor: cfg.floor != null ? Number(cfg.floor) : 0.5,
    // Stated, not implied: this record changed nothing. A future reader finding
    // these lines must not be able to mistake them for refusals that happened.
    effect: 'none — shadow record only, no order was affected',
  };
}

/**
 * The human line for a shadow record. Never says "would have refused", because
 * without a provider answer this shadow does not know that — and a shadow that
 * overclaims is worse than no shadow.
 */
function describeShadow(record) {
  const r = record || {};
  const o = r.order || {};
  return 'AI gate SHADOW observed ' + (o.side || '?') + ' ' + (o.quantity == null ? '?' : o.quantity)
    + ' ' + (o.symbol || '?')
    + ' — gateway ' + (r.gateway && r.gateway.allowed ? 'ALLOWED' : 'REFUSED')
    + (r.lookahead && r.lookahead.ok === false
      ? ', ' + r.lookahead.violations.length + ' LOOKAHEAD violation(s)'
      : '')
    + '. No order was affected.';
}

module.exports = { MODE, shouldObserve, observe, describeShadow };
