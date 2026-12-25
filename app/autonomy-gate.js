'use strict';
// ── Autonomy gate — the ASSIST toggle ──────────────────────────────────────
// Anoop, 2026-08-26: "i am okay if you want to take control and take trades.
// there should be a toggle that says give control so that i know you are
// incharge on the trades. you should enter and exit with profits."
//
// Anoop, 2026-10-01: "instead of confusing in 4 modes lets merge all the modes
// into just one as ASSIST."
//
// This is that toggle, and as of today it has two positions:
//
//   OFF (MYSELF)  — Anoop trades. The app advises.
//   ASSIST        — the app proposes a ticket for every setup. ANOOP APPROVES
//                   EACH ONE. The app then places it. Real orders, human in
//                   the loop per trade, every time.
//
// ── WHAT THIS FILE USED TO BE, AND WHY IT IS SMALLER NOW ───────────────────
// It was a four-rung ladder (MYSELF -> SHADOW -> ASSIST -> CONTROL) with a
// hard evidence bar in front of CONTROL: 40 resolved trades per playbook,
// profit factor 1.3 after costs, 20 consecutive SHADOW days, observed drawdown
// under 40% of the account limit, and a human-only armer check. That bar
// existed because the first real backtest of all three playbooks over live MNQ
// bars returned NEGATIVE expectancy on every one, on samples of 1 to 4 trades
// — and automating that produces losses faster, not profits faster.
//
// The bar is not being lowered. Its SUBJECT is gone: CONTROL no longer exists,
// so nothing can place an order unattended and there is nothing left for an
// evidence bar to guard. `autonomy-modes.js` removes 'live' from
// EXECUTING_MODES by construction, so this is not a setting — it is not
// expressible.
//
// That also retires the evidence-bar WAIVER (rules.json autonomyGate,
// 2026-09-23), which had granted CONTROL to C-ADX against 3 resolved trades on
// a bar of 40. Until today that waiver was live and unattended execution was
// genuinely reachable. Removing the rung is a strictly larger safety margin
// than the waived bar provided, so nothing of value is lost by dropping both.
//
// ── WHAT STILL BOUNDS ASSIST ───────────────────────────────────────────────
// Not a track record — the human. Three things, none of them removable here:
//   1. NOTHING IS SUBMITTED WITHOUT A CLICK. handleTradeConfirm in server.js
//      remains the only code path that can place an order.
//   2. THE PER-TRADE RISK CAP still applies to every ticket
//      (autonomy-modes.riskCapUsd, always the tighter of the mode cap and the
//      global perTradeMaxLoss).
//   3. ONLY A HUMAN MAY ARM IT. Checked below against an allow-list, not a
//      truthiness test — see isHumanArmer.
//
// ASSIST was deliberately never gated on evidence, and that reasoning survives
// the merge intact: ASSIST is where the record of REAL execution starts
// existing (do entries fill, does the stop land where the plan said, does
// slippage eat the edge), and requiring that record up front would make the
// mode permanently unreachable for a circular reason. It also produces a
// signal nothing else can: every ticket Anoop REFUSES is a labelled example of
// the machine wanting a trade his judgement rejected, with the outcome
// observable afterwards.
//
// PURE. Decides; does not act. server.js owns the order path and the
// persistence of the toggle.

// Kept in lockstep with autonomy-modes.js MODES — required so a mode that
// exists in one file cannot be silently unknown (and therefore read as 'off')
// in the other. Imported rather than re-declared for exactly that reason, and
// normaliseMode is imported too so the LEGACY migration ('live' -> 'assist',
// 'shadow' -> 'off') has one definition rather than two.
const { MODES, normaliseMode } = require('./autonomy-modes');

// The only identities that count as a human arming ASSIST. Deliberately an
// allow-list rather than a deny-list: a new automated caller must be added
// here on purpose to gain the privilege, instead of inheriting it by happening
// not to match a blocked pattern.
const HUMAN_ARMERS = new Set(['anoop']);

function isHumanArmer(armedBy) {
  return HUMAN_ARMERS.has(String(armedBy || '').trim().toLowerCase());
}

/**
 * Can the gate operate in the mode requested?
 *
 * @param {object} state  { mode, armedBy, armedAt }
 * @returns {object} { allowed, effectiveMode, blockers[], summary }
 *
 * `evidence` and `opts` are accepted and ignored. Every caller still passes
 * them (server.js builds an evidence object per playbook, and
 * scripts/autonomy-report.js passes rules), and silently changing the arity
 * would make those call sites look wrong when they are merely now
 * over-specified. They become unused the day those callers are tidied.
 */
function evaluate(state, evidence, opts) {   // eslint-disable-line no-unused-vars
  const st = state || {};
  const requested = normaliseMode(st.mode);

  if (requested === 'off') {
    return {
      allowed: true, effectiveMode: 'off', blockers: [],
      summary: 'Manual trading. The app advises only.',
    };
  }

  // ── ASSIST — real orders, but only ones Anoop personally approves ────────
  // ── Only a HUMAN may arm it ──────────────────────────────────────────────
  // A truthy `armedBy` is not enough. This was caught during the very first
  // end-to-end test of the toggle on 2026-08-26: a scripted WebSocket message
  // set armedBy to a session id, which passed a plain truthiness check and
  // would have satisfied the human-confirmation requirement on behalf of a
  // human who never touched anything. The whole purpose of this field is that
  // a person decided; an automated path proving it decided is worthless.
  //
  // So the value must match a known human identity. Anything else — a session
  // id, a hostname, a service account, an empty string — is not confirmation.
  if (!isHumanArmer(st.armedBy)) {
    return {
      allowed: false,
      // FAILS CLOSED TO OFF. Before the merge this fell back to SHADOW, which
      // recorded without placing; with no SHADOW rung left, OFF is the only
      // state that also places nothing. Falling back to ASSIST-minus-a-check
      // would be the one failure here that could cost money.
      effectiveMode: 'off',
      blockers: [st.armedBy
        ? `armed by "${st.armedBy}", which is not a human identity — Anoop must flip this himself`
        : 'no human confirmation recorded — Anoop must flip this himself'],
      summary: 'ASSIST refused (not armed by a human) — the app is advising only.',
    };
  }

  return {
    allowed: true, effectiveMode: 'assist', blockers: [],
    summary: 'ASSIST: the app proposes a ticket for every setup. Nothing is placed until you approve it.',
  };
}

// One-line status for the UI badge. The whole point of the toggle is that
// Anoop can tell at a glance who is in charge, so this must never be ambiguous.
function badge(result) {
  const r = result || {};
  // Says "you approve" rather than naming the app, because the one thing that
  // must never be ambiguous in ASSIST is whose click places the order.
  if (r.effectiveMode === 'assist') return { text: 'ASSIST — you approve every trade', tone: 'assist' };
  return { text: 'YOU ARE TRADING', tone: 'off' };
}

module.exports = { evaluate, badge, normaliseMode, isHumanArmer, MODES, HUMAN_ARMERS };
