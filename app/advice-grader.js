'use strict';
/* ── advice-grader.js — "did the advice hold?" (2026-09-24) ──────────────────
 * The one loop the app was missing: every coach (THE LOOP, the cycle coaches,
 * the post-session analyst) SAYS something, and nothing ever checks whether it
 * changed what happened next. This module turns the CHECKABLE instruction
 * inside a coaching artifact into a machine-checkable check, and grades it
 * against the next measured day.
 *
 * THE HONEST LIMIT, STATED UP FRONT: only instructions a machine can verify
 * are gradeable. "Cap tomorrow at 6", "stand down", "stop trading after two
 * losses" are. "Be more disciplined" is not — and prose with no checkable
 * instruction grades to NOTHING, which is itself the finding (an advisor that
 * only says "be more disciplined" can never be held to it).
 *
 * PURE. Unit-tested in test/advice-grader.test.js.
 */

/** The LOOP's forced decision line (its persona demands ONE checkable
 *  decision). Bounded regexes; returns {kind, …} or null when the prose
 *  carries no machine-checkable instruction. */
function parseLoopDecision(text) {
  const s = String(text || '');
  let m;
  // "cap at 6", "cap tomorrow at 6 contracts", "max 6", "size at 6" — the
  // number may sit up to ~20 chars after the keyword (but never past it).
  if ((m = s.match(/\b(?:cap|max(?:imum)?|size)\b[^0-9]{0,20}(\d+)/i))) {
    return { kind: 'sizeCap', cap: Number(m[1]) };
  }
  if (/\bstand[ -]?down\b/i.test(s) || /\bsession is over\b/i.test(s) || /\bno (?:more|further) trades?\b/i.test(s)) {
    return { kind: 'standDown' };
  }
  const WORD = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  if ((m = s.match(/\bstop (?:trading )?after\b[^0-9]{0,20}(one|two|three|four|five|\d+)/i))) {
    const n = WORD[String(m[1]).toLowerCase()] != null ? WORD[String(m[1]).toLowerCase()] : Number(m[1]);
    return { kind: 'stopAfterLosses', n: n };
  }
  return null;
}

// ── The cycle-coach HABITS (2026-09-24) ─────────────────────────────────────
// The per-DAY battery asks two TYPED questions — the habit to REPEAT and the
// habit to STOP — as a fixed choice set (exit-battery.js DAY_QUESTION_GROUP).
// Each choice maps to a flag the app already counts, so a habit CAN be graded
// against the next day. A choice with no measurable proxy (no_plan today)
// returns null — an honest "uncheckable", never an invented tick.
const HABIT_MEASURES = Object.freeze({
  repeat_habit: {
    take_signal:   { measure: 'skippedWinners',     want: 0, label: 'take the next planned signal' },
    hold_winners:  { measure: 'exitedEarlyWinners', want: 0, label: 'hold winners to target' },
    protect_green: { measure: 'givebackUsd',        want: 0, label: 'protect the green day' },
    small_size:    { measure: 'overCapCount',       want: 0, label: 'keep size small' },
  },
  stop_habit: {
    early_exits:   { measure: 'exitedEarlyWinners', want: 0, label: 'stop exiting winners early' },
    skip_signals:  { measure: 'skippedWinners',     want: 0, label: 'stop skipping planned signals' },
    size_up:       { measure: 'overCapCount',       want: 0, label: 'stop sizing up after losses' },
    // 2026-09-24: now measurable — a trade taken with no signal, no playbook
    // and no written plan for the day was entered without a plan at entry.
    no_plan:       { measure: 'planMissingCount',   want: 0, label: 'stop trading without a plan' },
  },
});

/** Turn a habit choice into a checkable instruction, or null if uncheckable. */
function parseHabit(kind, choice) {
  const g = HABIT_MEASURES[kind];
  if (!g || !g[choice]) return null;
  const m = g[choice];
  if (!m.measure) return null;
  return { kind: 'habit', habit: kind, choice: choice, measure: m.measure, want: m.want, label: m.label };
}

/**
 * Grade one check against a measured day.
 * @param {{kind:string, cap?:number, n?:number, measure?:string, want?:number}} check
 * @param {object} dayFacts { maxSize, tradeCount, losses, tradedAtAll, tradesAfterLossN, skippedWinners, exitedEarlyWinners, overCapCount, givebackUsd }
 * @returns {{held:boolean|null, evidence:string}|null} — held null = uncheckable today
 */
function grade(check, dayFacts) {
  const f = dayFacts || {};
  if (!check) return null;
  // Habits grade against the same day facts, by their measured proxy.
  if (check.kind === 'habit') {
    const v = f[check.measure];
    if (v == null || !Number.isFinite(Number(v))) return { held: null, evidence: check.measure + ' not measurable today' };
    const n = Number(v);
    return { held: n <= check.want, evidence: check.measure + ' was ' + n + ' (the habit said ' + check.want + ' or less)' };
  }
  switch (check.kind) {
    case 'sizeCap':
      if (!Number.isFinite(f.maxSize)) return { held: null, evidence: 'max size not measurable today' };
      return { held: f.maxSize <= check.cap, evidence: 'today\'s max size was ' + f.maxSize + ' (the advice said ' + check.cap + ' or less)' };
    case 'standDown':
      if (f.tradedAtAll == null) return { held: null, evidence: 'could not tell whether he traded today' };
      return { held: f.tradedAtAll === false, evidence: f.tradedAtAll ? 'he traded today — the advice said stand down' : 'he stood down: no trades today' };
    case 'stopAfterLosses':
      if (!Number.isFinite(f.tradesAfterLossN)) return { held: null, evidence: 'the loss sequence was not measurable today' };
      return { held: f.tradesAfterLossN <= 0, evidence: 'after the ' + check.n + 'th loss he traded ' + f.tradesAfterLossN + ' more time' + (f.tradesAfterLossN === 1 ? '' : 's') };
    default:
      return null;
  }
}

/** One-line outcome for chat / the day review. Names the check and the verdict. */
function summarize(check, outcome) {
  if (!check) return 'The advice carried no machine-checkable instruction — it cannot be held to account.';
  const label = check.kind === 'sizeCap' ? 'cap at ' + check.cap
    : check.kind === 'standDown' ? 'stand down'
    : check.kind === 'stopAfterLosses' ? 'stop after ' + check.n + ' losses'
    : check.kind === 'habit' ? (check.label || check.choice)
    : check.kind === 'commitment' ? (check.label || 'week commitment')
    : 'advice';
  if (!outcome) return 'Advice (' + label + ') — not graded yet.';
  if (outcome.held == null) return 'Advice (' + label + ') — uncheckable today: ' + outcome.evidence + '.';
  return (outcome.held ? '✓ HELD — ' : '✗ BROKEN — ') + label + ': ' + outcome.evidence + '.';
}

module.exports = { parseLoopDecision, parseHabit, grade, summarize, HABIT_MEASURES };
