'use strict';
/* ── fallback-ladder.js — the deterministic fallback ladder (2026-09-22) ─────
 * Anoop's green light: "the fallback ladder as explicit deterministic control
 * flow ... which map[s] cleanly onto what exists."
 *
 * WHY THIS EXISTS. Every Jev-backed surface in this app already fails open: a
 * 401, a 429, a timeout or a missing key becomes "no answer", never an
 * exception (typesafe-client.js rule 1). Fail-open is the right default for a
 * single call, but it is a POOR description of what the loop is doing. "Jev
 * returned nothing" and "Jev returned nothing, and this is the third failure in
 * a row, and the last bar is forty minutes old" are different situations with
 * different correct behaviour, and nothing in the app could tell them apart.
 *
 * This module names the situation. It is the jev-loop ladder (RUN, REDUCE,
 * HOLD, RULES_ONLY, KILL) reduced to what this codebase can support, and
 * re-expressed as a PURE FUNCTION over inputs the app already has.
 *
 * WHAT IT IS NOT — and this is the load-bearing sentence in this file.
 * It does not gate orders, size, stops, or the confirm path. It decides what
 * the JUDGMENT LAYER may do: whether to spend a call, whether an answer may be
 * shown, whether the expensive escalation is worth buying. The only gate that
 * can put an order in front of the broker is still trade-confirm-rules.js via
 * handleTradeConfirm, and TYPESAFE_SPEC.md's red lines say Jev and everything
 * downstream of it stays out of that path. A ladder that could stop a trade
 * would be a new enforcement mechanism added by the back door, which is exactly
 * what the red lines forbid.
 *
 * The five rungs, and the condition that selects each — evaluated most severe
 * first, first match wins, so precedence is readable rather than emergent:
 *
 *   KILL        a halt flag is set, or a hard breach, or the day stop is spent
 *   RULES_ONLY  Jev is down, or has failed repeatedly — deterministic only
 *   HOLD        the inputs are LATE (stale bar, stale quote, outside the window)
 *   REDUCE      something is degraded (a soft breach, a failure, high latency,
 *               or the session is about to close) — buy less, ask less
 *   RUN         every input nominal
 *
 * Ordering is deliberate: staleness (HOLD) ranks BELOW a dead model
 * (RULES_ONLY), because "the model is down" is a fact about the whole session
 * while "this bar is late" is a fact about one read, and the more durable
 * condition should own the label. Both of them rank below a spent day stop.
 */

const RUNGS = ['RUN', 'REDUCE', 'HOLD', 'RULES_ONLY', 'KILL'];

// Higher = more severe. Named so a caller can compare without importing an
// ordinal by position, which silently breaks if RUNGS is ever reordered.
const SEVERITY = Object.freeze({ RUN: 0, REDUCE: 1, HOLD: 2, RULES_ONLY: 3, KILL: 4 });

// Human-facing names for a badge. RULES_ONLY is the one that needed a space.
const LABELS = Object.freeze({
  RUN: 'RUN', REDUCE: 'REDUCE', HOLD: 'HOLD', RULES_ONLY: 'RULES ONLY', KILL: 'KILL',
});

/**
 * What each rung PERMITS. One table, so a rung can never be given a permission
 * in one call site and denied it in another — the failure mode that makes a
 * ladder decorative.
 */
const ACTIONS = Object.freeze({
  RUN: { runLoop: true, allowBattery: true, allowUseJudgment: true, requireDeterministicOnly: false, allowEscalation: true, reduceQuestions: false, emitJudgments: true },
  REDUCE: { runLoop: true, allowBattery: true, allowUseJudgment: true, requireDeterministicOnly: false, allowEscalation: false, reduceQuestions: true, emitJudgments: true },
  HOLD: { runLoop: true, allowBattery: false, allowUseJudgment: false, requireDeterministicOnly: false, allowEscalation: false, reduceQuestions: false, emitJudgments: false },
  RULES_ONLY: { runLoop: true, allowBattery: false, allowUseJudgment: false, requireDeterministicOnly: true, allowEscalation: false, reduceQuestions: false, emitJudgments: false },
  KILL: { runLoop: false, allowBattery: false, allowUseJudgment: false, requireDeterministicOnly: true, allowEscalation: false, reduceQuestions: false, emitJudgments: false },
});

const DEFAULTS = Object.freeze({
  // A 15m bar more than two bars old is not "the current bar". Two, not one:
  // one missed poll is normal against a single CDP connection already shared by
  // every monitor (see withChartLock), and one bar would flap on jitter.
  staleBarMs: 30 * 60 * 1000,
  staleQuoteMs: 90 * 1000,
  // Three consecutive failures before the model is called DOWN. One is a blip.
  jevFailureLimit: 3,
  // At 80% of the day stop, buy less. The remaining 20% is the only part of the
  // day where a mistake is still affordable.
  softBreachPct: 0.8,
  nearCloseMs: 15 * 60 * 1000,
  degradedLatencyMs: 3000,
});

/**
 * A strict numeric read. Number(null), Number('') and Number(false) are all 0
 * and 0 is finite, so a plain isFinite(Number(v)) reads a MISSING day stop as a
 * $0 stop — the same trap autonomy-modes.strictNumber() documents, and here it
 * would mean "no ceiling was configured" scoring as "the ceiling is zero" and
 * killing every session. Absent must stay absent.
 */
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Tunables for this feature, straight off rules.json.typesafe.ladder. */
function ladderSettings(rules) {
  const t = (rules && rules.typesafe) || {};
  const l = (t.ladder && typeof t.ladder === 'object') ? t.ladder : {};
  const pick = (key) => { const n = num(l[key]); return n != null && n >= 0 ? n : DEFAULTS[key]; };
  const pct = num(l.softBreachPct);
  return {
    enabled: l.enabled !== false,
    staleBarMs: pick('staleBarMs'),
    staleQuoteMs: pick('staleQuoteMs'),
    jevFailureLimit: pick('jevFailureLimit'),
    softBreachPct: (pct != null && pct > 0 && pct <= 1) ? pct : DEFAULTS.softBreachPct,
    nearCloseMs: pick('nearCloseMs'),
    degradedLatencyMs: pick('degradedLatencyMs'),
  };
}

function actionsFor(rung) {
  return Object.assign({}, ACTIONS[rung] || ACTIONS.HOLD);
}

function decide(rung, reason, extra) {
  return Object.assign({
    rung,
    label: LABELS[rung] || rung,
    severity: SEVERITY[rung] != null ? SEVERITY[rung] : SEVERITY.HOLD,
    reason: reason || null,
    actions: actionsFor(rung),
  }, extra || {});
}

function money(n) { return '$' + Math.round(n); }
function mins(ms) { return Math.round(ms / 60000) + ' min'; }

/**
 * The ladder. PURE: same inputs -> same rung, no clock, no disk, no network.
 * The clock is passed in rather than read, so a test can pin it and a replay
 * can re-derive what the ladder said at the time — the same reason every other
 * module in this app takes its day stamp as an argument.
 *
 * input = {
 *   jev:     { available, consecutiveFailures, lastOkAgoMs, lastLatencyMs,
 *              expected, reason }
 *   data:    { barAgeMs, quoteAgeMs }
 *   risk:    { halted, breach: 'none'|'soft'|'hard', dayLossUsd, dayStopUsd }
 *   session: { inWindow, minutesToClose }
 *   mode:    'off'|'shadow'|'assist'|'live'   (informational — see the header)
 * }
 */
function rungFor(input, cfg) {
  const i = (input && typeof input === 'object') ? input : {};
  const c = cfg || DEFAULTS;
  const jev = (i.jev && typeof i.jev === 'object') ? i.jev : {};
  const data = (i.data && typeof i.data === 'object') ? i.data : {};
  const risk = (i.risk && typeof i.risk === 'object') ? i.risk : {};
  const session = (i.session && typeof i.session === 'object') ? i.session : {};

  const snapshot = {
    jevAvailable: jev.available === true ? true : (jev.available === false ? false : null),
    jevFailures: num(jev.consecutiveFailures),
    jevLatencyMs: num(jev.lastLatencyMs),
    barAgeMs: num(data.barAgeMs),
    quoteAgeMs: num(data.quoteAgeMs),
    breach: risk.breach || 'none',
    halted: risk.halted === true,
    dayLossUsd: num(risk.dayLossUsd),
    dayStopUsd: num(risk.dayStopUsd),
    inWindow: session.inWindow === true ? true : (session.inWindow === false ? false : null),
    minutesToClose: num(session.minutesToClose),
    mode: i.mode || null,
  };

  const dayStop = snapshot.dayStopUsd;
  const dayLoss = snapshot.dayLossUsd;

  // ── KILL ────────────────────────────────────────────────────────────────
  if (snapshot.halted === true) {
    return decide('KILL', 'a halt flag is set', { snapshot });
  }
  if (snapshot.breach === 'hard') {
    return decide('KILL', 'a hard risk breach is recorded', { snapshot });
  }
  if (dayStop != null && dayStop > 0 && dayLoss != null && dayLoss >= dayStop) {
    return decide('KILL', 'the day stop is spent (' + money(dayLoss) + ' of ' + money(dayStop) + ')', { snapshot });
  }

  // ── RULES_ONLY ──────────────────────────────────────────────────────────
  if (jev.available === false) {
    return decide('RULES_ONLY', 'Jev is down' + (jev.reason ? ' (' + String(jev.reason).slice(0, 120) + ')' : ''), { snapshot });
  }
  const failures = snapshot.jevFailures;
  if (failures != null && failures >= c.jevFailureLimit) {
    return decide('RULES_ONLY', failures + ' consecutive failed calls (limit ' + c.jevFailureLimit + ')', { snapshot });
  }
  const silent = num(jev.lastOkAgoMs);
  if (jev.expected === true && silent != null && silent > c.staleQuoteMs * 10) {
    // Silence is only evidence of being down when a call was EXPECTED in the
    // window. A quiet weekend must not read as an outage, so this branch is
    // reachable only when the caller says a call was due.
    return decide('RULES_ONLY', 'no successful call in ' + mins(silent), { snapshot });
  }

  // ── HOLD ────────────────────────────────────────────────────────────────
  if (snapshot.inWindow === false) {
    return decide('HOLD', 'outside the session window', { snapshot });
  }
  if (snapshot.barAgeMs != null && snapshot.barAgeMs > c.staleBarMs) {
    return decide('HOLD', 'the newest bar is ' + mins(snapshot.barAgeMs) + ' old (limit ' + mins(c.staleBarMs) + ')', { snapshot });
  }
  if (snapshot.quoteAgeMs != null && snapshot.quoteAgeMs > c.staleQuoteMs) {
    return decide('HOLD', 'the quote is ' + mins(snapshot.quoteAgeMs) + ' old', { snapshot });
  }

  // ── REDUCE ──────────────────────────────────────────────────────────────
  if (snapshot.breach === 'soft') {
    return decide('REDUCE', 'a soft risk breach is recorded', { snapshot });
  }
  if (dayStop != null && dayStop > 0 && dayLoss != null && dayLoss >= c.softBreachPct * dayStop) {
    const pct = Math.round((dayLoss / dayStop) * 100);
    return decide('REDUCE', 'the day is ' + pct + '% into its stop', { snapshot });
  }
  if (failures != null && failures > 0) {
    return decide('REDUCE', failures + ' failed call' + (failures === 1 ? '' : 's') + ' since the last success', { snapshot });
  }
  if (snapshot.jevLatencyMs != null && snapshot.jevLatencyMs > c.degradedLatencyMs) {
    return decide('REDUCE', 'the last call took ' + Math.round(snapshot.jevLatencyMs) + 'ms', { snapshot });
  }
  if (snapshot.minutesToClose != null && snapshot.minutesToClose >= 0 && snapshot.minutesToClose <= c.nearCloseMs / 60000) {
    return decide('REDUCE', Math.round(snapshot.minutesToClose) + ' min to the close', { snapshot });
  }

  return decide('RUN', 'every input nominal', { snapshot });
}

/** A one-line, chat-safe description. Never a number, never a probability. */
function describe(decision) {
  const d = decision || {};
  const label = d.label || 'UNKNOWN';
  return d.reason ? (label + ' — ' + d.reason) : label;
}

/** The more severe of two rungs. For a caller folding several conditions. */
function worseOf(a, b) {
  const sa = SEVERITY[a] != null ? SEVERITY[a] : -1;
  const sb = SEVERITY[b] != null ? SEVERITY[b] : -1;
  if (sa < 0) return b;
  if (sb < 0) return a;
  return sa >= sb ? a : b;
}

function isAtLeast(rung, floor) {
  const s = SEVERITY[rung];
  const f = SEVERITY[floor];
  return s != null && f != null && s >= f;
}

/**
 * The ledger row. Append-only, beside the TypeSafe calls, so that in a few
 * weeks "how often was the loop actually RUN" is a fact rather than a memory —
 * the same reason typesafe-client keeps a call ledger it does not yet read.
 */
function ladderRow(decision, opts) {
  const o = opts || {};
  const d = decision || {};
  return {
    ts: o.ts || new Date().toISOString(),
    day: o.day || null,
    phase: 'ladder',
    rung: d.rung || null,
    reason: d.reason || null,
    trigger: o.trigger || null,
    source: o.source || null,
    snapshot: d.snapshot || null,
  };
}

module.exports = {
  RUNGS, SEVERITY, LABELS, ACTIONS, DEFAULTS,
  ladderSettings, rungFor, actionsFor, describe, worseOf, isAtLeast, ladderRow, num,
};
