'use strict';
/* ── coach-path.js — the corrected path, written from TYPED labels ──────────
 * (2026-09-23). Anoop: "make use of JEV in most of it ... instead of high
 * token cost of deepseek." The docs (docs.typesafe.ai, re-read 2026-09-23) say
 * Jev returns typed decisions — choice / noul / score — and NEVER writes
 * prose. So the per-trade and per-day coaches are rebuilt exactly on that
 * line: deterministic code composes the corrective path from the verdict and
 * Jev's typed labels. The sentences are fixed templates; the MODEL's job is
 * choosing the labels, not the words. DeepSeek prose stays available behind a
 * rules.json switch for the rare case, and is OFF by default — the user's
 * explicit cost instruction.
 *
 * THE DIVISION, ONCE MORE (same as exit-battery.js):
 *   signal-verdict.js   → WHAT happened (deterministic)
 *   exit-battery.js     → WHY (Jev typed labels: choice / noul)
 *   THIS module         → the fixed sentences that turn WHAT + WHY into the
 *                         corrected path (deterministic templates)
 *   DeepSeek            → optional prose, off by default
 *
 * Pure. No I/O. Unit-tested in test/coach-path.test.js.
 */

// Fixed sentence templates keyed by (verdict, label). Every template is
// advisory wording only — no order words appear in any of them by
// construction, which is also what coach-guard.js re-checks at the boundary.
const PATH_LINES = Object.freeze({
  'skipped-WINNER': {
    'no conviction': 'Next time the signal fires and the plan is written, the default is IN the trade. Conviction is allowed to say no — a written reason is required before it does.',
    'not at the desk': 'The plan won without you because you were away. Next time the alert is the entry trigger: on the alert, at the desk, in the trade.',
    'rules blocked it': 'The rules blocked this one and the plan still won. That is a rule to re-read before the next signal, not a license to ignore it.',
    'missed the alert': 'The alert fired and was missed. Fix the notification path first — a plan you do not hear is a plan you do not trade.',
    'decided it was weak': 'You judged it weak and it ran to target. Log that judgment before the next session: if the judgment keeps losing to the plan, the plan wins on default.',
    __default: 'The skip, not the plan, is what failed. The one action: be in the next valid signal of this playbook, as planned.',
  },
  'exited-early-WINNER': {
    fear: 'The exit was driven by fear and left money on the table. The one action: decide the exit at entry, then walk away until either level trades.',
    'a new signal': 'A new signal stole the exit from the plan. One trade, one plan: the new signal waits its turn.',
    greed: 'Greed cut the winner short to take what was already there. The target was priced; let it pay.',
    __default: 'The entry was right and the exit left money. The one action: the exit was decided at entry — hold to the plan level.',
  },
  'exited-early-LOSS': {
    fear: 'Fear cut a loser early and it kept losing. Count the saved dollars once — then note that the unplanned part is not a method.',
    __default: 'An unplanned cut that worked out. The one action: keep the cut, drop the improvisation — write the stop at entry.',
  },
  'followed-plan-LOSS': {
    __default: 'The plan lost honestly. The one action: review the plan, not the way it was followed. If the plan keeps losing, change the plan.',
  },
});

/** The corrected path for one verdict + its typed labels. Lines only. */
function tradePath(verdict, labels) {
  const v = verdict || {};
  const l = labels || {};
  const map = PATH_LINES[v.verdict] || PATH_LINES['followed-plan-LOSS'];
  const driver = l.what_drove_exit || l.skip_reason || null;
  const line = (map[driver] || map.__default);
  const out = [line];
  if (l.mistake_class) out.push('Mistake class: ' + l.mistake_class + '.');
  if (l.blame) out.push('Where it sat: ' + l.blame + '.');
  if (v.verdict === 'exited-early-WINNER' && v.leftOnTableUsd != null && v.leftOnTableUsd > 0) {
    out.push('The measured cost of this one exit: $' + Number(v.leftOnTableUsd).toFixed(2) + ' left on the table.');
  }
  return out;
}

// The per-day review: a fixed 4-line shape, filled with counted facts and the
// day battery's typed labels. No prose model involved.
function dayReview(counts, labels) {
  const c = counts || {};
  const l = labels || {};
  const lines = [];
  lines.push('DAY ' + (c.day || '?') + ': ' + (c.trades || 0) + ' trade' + ((c.trades === 1) ? '' : 's') + ', day P&L $' + Number(c.pnl || 0).toFixed(2) + '.');
  lines.push('Skipped winners ' + (c.skippedWinners || 0) + ' · taken losers ' + (c.takenLosers || 0) + ' · distance to target ' + (c.distanceUsd != null ? '$' + Number(c.distanceUsd).toFixed(2) : 'unverified') + '.');
  if (l.repeat_habit) lines.push('Habit to repeat tomorrow: ' + l.repeat_habit + '.');
  if (l.stop_habit) lines.push('Habit to stop: ' + l.stop_habit + '.');
  // 2026-09-23: his own written note and the overnight/Asian scan both become
  // part of the day review — his words first, then what the playbooks did
  // while the app was asleep. Additive: absent → the fixed 4-line shape.
  if (c.note) lines.push('YOUR NOTE: ' + c.note + '.');
  if (c.overnight) lines.push('Overnight/Asian: ' + c.overnight + '.');
  // 2026-09-24: how yesterday's checkable advice scored against today.
  if (Array.isArray(c.advice) && c.advice.length) lines.push('ADVICE GRADED: ' + c.advice.join(' · ') + '.');
  while (lines.length < 4) lines.push('(the typed read carried no further labels)');
  return lines.slice(0, 8);
}

module.exports = { PATH_LINES, tradePath, dayReview };
