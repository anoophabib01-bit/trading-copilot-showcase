'use strict';
/* ── autonomy-exec.js — may the app submit this setup with NO click? (2026-09-23) ──
 *
 * WHY THIS EXISTS
 * Anoop, 2026-09-23: "i do not want to act. i want the app to act when the setup
 * arrives and it should place order with stoploss and take profit."
 *
 * Until this file, that was IMPOSSIBLE in this app, and not for a config reason.
 * The ticket path (autonomy-ticket.js -> 'trade-ticket-suggested' -> the Confirm
 * button -> handleTradeConfirm) was the only route to a real order, and every one
 * of those steps needs a human. CONTROL — the rung that is supposed to mean "the
 * app acts" — differed from ASSIST by a badge and nothing else: this file is the
 * missing half, exactly as autonomy-ticket.js was the missing half of ASSIST.
 *
 * ── THE ONE RULE THAT MAKES THIS SAFE TO HAVE ──────────────────────────────
 * IT DECIDES; IT DOES NOT SUBMIT. The caller still routes the payload through
 * handleTradeConfirm, which remains the ONLY code path that can open a position.
 * Every gate that guards money — dedup, the view-only guard, day stop, drawdown
 * headroom, the per-trade risk ceiling, TV_ALLOW_LIVE_ORDERS, order-gateway —
 * therefore still runs, unchanged and unattended, on the far side of this
 * decision. If this file is wrong in the permissive direction, the worst it can
 * do is ask a function that is still allowed to say no.
 *
 * ── THE GATE, NOT THE MODE ─────────────────────────────────────────────────
 * server.js has two different answers to "which mode are we in":
 *   currentAutonomyMode()  — the mode that was ASKED for (state.json + enabled)
 *   evaluateAutonomy()     — the mode the GATE actually GRANTED
 * These disagree by construction, deliberately: autonomy-gate.js refuses CONTROL
 * and holds the request at SHADOW. For a ticket that a human is about to look at,
 * the difference is cosmetic. For an order that leaves with nobody watching, it
 * is the whole question — so this module takes the GATE's verdict and refuses
 * outright when it is not handed one. It never reads the requested mode.
 *
 * And it asks per PLAYBOOK, because autonomy is granted per playbook: the gate's
 * livePlaybooks is the allow-list, and a playbook absent from it has not earned
 * unattended execution even if the mode as a whole has.
 *
 * ── FAIL-CLOSED, EVERY TIME ────────────────────────────────────────────────
 * Same discipline as autonomy-ticket.decideTicket and autonomy-modes.strictNumber:
 * an unknown is never the safe case. A missing gate result, a missing target, an
 * unreadable size or an absent arming flag each produce a REFUSAL — never a
 * permissive default — and each refusal carries its reason, because "how often
 * did the machine want to act and something refused it" is a finding, and it is
 * unanswerable if every refusal is the word 'no'.
 *
 * PURE. Reads config and a decision; returns a decision. Writes nothing, places
 * nothing, imports nothing (autonomy-ticket.js does the same and for the same
 * reason: it must be unit-testable against the REAL registry and REAL gate).
 */

// armSetup plans a 'C' (or the retired 'LTF-ENGULF') as Playbook A — see its own
// aliasing — and autonomy-ticket.js already normalised it before returning the
// offer. Kept here so the playbook compared against the gate's allow-list is the
// same string the gate was evaluated with.
function canonicalPlaybook(playbook) {
  const p = String(playbook || '');
  return (p === 'C' || p === 'LTF-ENGULF') ? 'A' : p;
}

// Number(null), Number('') and Number([]) are all 0 and 0 is finite, so a plain
// isFinite check reads a MISSING price as a real one at zero. Same trap
// autonomy-modes.strictNumber was written for; same fix.
function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean' || Array.isArray(v) || typeof v === 'object') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function refuse(reason, extra) {
  return Object.assign({ submit: false, reason: reason, payload: null }, extra || {});
}

/**
 * Should CONTROL submit this fired setup unattended?
 *
 * @param {object} input
 *   offer              the result of autonomy-ticket.decideTicket (emit + payload)
 *   gate               the result of evaluateAutonomy(): { allowed, effectiveMode,
 *                      livePlaybooks, blockers } — REQUIRED, never inferred
 *   rules              active rules (rules.json)
 *   liveOrdersEnabled  process.env.TV_ALLOW_LIVE_ORDERS === '1' (boolean, passed
 *                      in rather than read here so the module stays pure)
 * @returns {{submit:boolean, reason:string, requestId?:string, payload?:object}}
 */
function decideAutoSubmit(input) {
  const i = input || {};

  // ── 1. There must be an approvable ticket to begin with ────────────────────
  // decideTicket has already enforced the registry's shadowOnly promise, the
  // mode's enable flag, silence, a fully-priced plan, a known symbol and the
  // per-trade risk ceiling. Re-deciding any of it here would be a second opinion
  // that can drift; the absence of an offer is simply the end of the question.
  const offer = i.offer;
  if (!offer || typeof offer !== 'object' || offer.emit !== true) {
    return refuse('no approvable ticket was produced for this setup'
      + ((offer && offer.reason) ? ' (' + offer.reason + ')' : ''));
  }
  const offerPayload = offer.payload;
  if (!offerPayload || typeof offerPayload !== 'object') {
    return refuse('the ticket carried no payload to submit');
  }

  // ── 2. THE GATE'S VERDICT, never the requested mode ───────────────────────
  // An absent gate is "we do not know whether CONTROL was granted", and not
  // knowing is not a licence. This is the one check that stops a state.json
  // saying 'live' from turning into an order on its own.
  const gate = i.gate;
  if (!gate || typeof gate !== 'object') {
    return refuse('the autonomy gate result was not supplied — refusing rather than assuming CONTROL was granted');
  }
  if (gate.allowed !== true || gate.effectiveMode !== 'live') {
    const blockers = Array.isArray(gate.blockers) ? gate.blockers : [];
    return refuse('the gate has not granted CONTROL'
      + (blockers.length ? ' (' + blockers.join('; ') + ')' : ''), { mode: gate.effectiveMode || null });
  }

  // ── 3. Autonomy is granted PER PLAYBOOK ───────────────────────────────────
  // The gate can grant CONTROL to one playbook and hold another, so the mode
  // being 'live' is not sufficient on its own.
  const playbook = canonicalPlaybook(offer.playbook != null ? offer.playbook : offerPayload.playbook);
  const livePlaybooks = Array.isArray(gate.livePlaybooks) ? gate.livePlaybooks.map(canonicalPlaybook) : [];
  if (!playbook) {
    return refuse('the offer does not say which playbook fired — an unattended order must be attributable');
  }
  if (!livePlaybooks.includes(playbook)) {
    return refuse(playbook + ' is not in the gate livePlaybooks list, so it has not earned unattended execution',
      { playbook: playbook, livePlaybooks: livePlaybooks });
  }

  // ── 4. The master kill switch ─────────────────────────────────────────────
  if (!(i.rules && i.rules.autonomyEnabled === true)) {
    return refuse('autonomy is disabled in rules.json — nothing acts unattended while that is false',
      { playbook: playbook });
  }

  // ── 5. Can an order physically leave this process? ────────────────────────
  // Checked here as well as inside handleTradeConfirm on purpose. There, it is
  // the refusal that stops the order; here, it stops the app from announcing an
  // unattended entry it was never able to make. Same fact, two different lies it
  // would otherwise tell.
  if (i.liveOrdersEnabled !== true) {
    return refuse('live orders are not enabled this session (TV_ALLOW_LIVE_ORDERS was not set at launch)',
      { playbook: playbook });
  }

  // ── 6. The payload must be complete enough to submit ──────────────────────
  const side = String(offerPayload.side || '').toLowerCase();
  if (side !== 'buy' && side !== 'sell') {
    return refuse('side "' + offerPayload.side + '" is neither buy nor sell — a guessed side is how a long becomes a short',
      { playbook: playbook });
  }
  const qty = finiteOrNull(offerPayload.size);
  if (qty == null || qty <= 0 || Math.floor(qty) !== qty) {
    return refuse('no whole contract size on the ticket — refusing to submit an unsized order',
      { playbook: playbook });
  }
  const stopPrice = finiteOrNull(offerPayload.stopPrice);
  if (stopPrice == null) {
    return refuse('the ticket carries no stop price — a naked entry is never submitted unattended',
      { playbook: playbook });
  }
  // The target is REQUIRED here, not optional. Anoop asked for both, and a
  // position with a stop and no target is a different trade from the one the
  // plan priced. If a plan ever legitimately has no target, this refusal is the
  // place that has to be changed on purpose rather than by omission.
  const targetPrice = finiteOrNull(offerPayload.targetPrice);
  if (targetPrice == null) {
    return refuse('the ticket carries no take-profit price — Anoop asked for both and a stop-only entry is a different trade',
      { playbook: playbook });
  }
  const symbol = String(offerPayload.symbol || '');
  if (!symbol) {
    return refuse('the ticket names no symbol — an order cannot be addressed', { playbook: playbook });
  }
  const sourceVerdictId = String(offerPayload.sourceVerdictId || '');
  if (!sourceVerdictId) {
    return refuse('the ticket carries no sourceVerdictId — without one the double-submit guard has no key to dedupe on',
      { playbook: playbook });
  }

  // The requestId is DERIVED, not random, so a retry of the same setup reaches
  // the same key and is refused by trade-confirm-dedup rather than placing a
  // second position. A random id here would make every retry a fresh order.
  return {
    submit: true,
    reason: playbook + ' has earned CONTROL and the ticket is complete — submitting unattended',
    playbook: playbook,
    requestId: 'auto-' + sourceVerdictId,
    payload: {
      requestId: 'auto-' + sourceVerdictId,
      sourceVerdictId: sourceVerdictId,
      side: side,
      // handleTradeConfirm reads 'qty'; the ticket calls it 'size'. Mapped here
      // so the vocabulary difference lives in exactly one place.
      qty: qty,
      symbol: symbol,
      stopPrice: stopPrice,
      targetPrice: targetPrice,
      playbook: playbook,
      riskUsd: offerPayload.riskUsd != null ? offerPayload.riskUsd : null,
      unattended: true,
    },
  };
}

module.exports = { decideAutoSubmit, canonicalPlaybook };
