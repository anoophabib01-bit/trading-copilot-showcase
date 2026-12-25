'use strict';
/* signal-verdict.js - what a resolved signal SAYS about how you handled it
 * (2026-09-23. Anoop: 'the last playbook D that signal and i did not take it as
 * per plan but if i had it would be a profitable trade. i want such mistakes to
 * be healed and not repeated.')
 *
 * Two machines already compute the raw facts: signal-outcome.js resolves the
 * counterfactual (would the plan have hit target or stop) for EVERY signal,
 * whether or not it was taken; signal-join matches a signal against his own
 * taken trade. This module is the one line that turns the two into a VERDICT:
 *
 *   skipped-WINNER      the painful one - you did not take it, the plan won
 *   exited-early-WINNER you took it but left before target - money on the table
 *   followed-plan-WIN   you took it and the plan worked
 *   skipped-LOSER       a good skip - the plan would have lost (reinforce)
 *   exited-early-LOSS   you cut it and it would have kept losing (fine, but
 *                       still an unplanned exit)
 *   followed-plan-LOSS  plan taken, plan lost - the honest loss
 *   pending             not resolved yet - no verdict exists
 *
 * The verdict is a label, never an order. Nothing in this module can place,
 * size, stop or close anything - its consumers are chat, THE LOOP and the two
 * Cycle Coaches.
 *
 * PURE. Unit-tested in test/signal-verdict.test.js.
 */

function verdictFor(outcome, trade, opts) {
  const o = outcome || {};
  const t = trade || {};
  const cfg = opts || {};

  const base = {
    playbook: o.playbook || null, tf: o.tf || null, signalTs: o.signalTs || o.signalTime || null,
    setupId: o.setupId || null, hit: o.hit || null,
    taken: t.taken === true, heldToTarget: t.heldToTarget === true, exitedEarly: t.exitedEarly === true,
    exitPnlUsd: Number.isFinite(Number(t.exitPnlUsd)) ? Number(t.exitPnlUsd) : null,
  };

  if (!base.hit) return Object.assign({}, base, { verdict: 'pending', reason: 'the signal has not resolved to a stop or target yet' });

  const won = base.hit === 'target';

  if (!base.taken) {
    return Object.assign({}, base, {
      verdict: won ? 'skipped-WINNER' : 'skipped-LOSER',
      reason: won
        ? 'the plan reached its target WITHOUT you - this is the trade that wins by being taken'
        : 'you skipped it and the plan would have LOST - the skip was correct; nothing to heal',
    });
  }

  if (!base.exitedEarly && base.heldToTarget) {
    return Object.assign({}, base, {
      verdict: won ? 'followed-plan-WIN' : 'followed-plan-LOSS',
      reason: won ? 'taken and held - the plan paid exactly as priced' : 'taken and held - an honest loss, no rule was broken',
    });
  }

  if (base.exitedEarly) {
    return Object.assign({}, base, {
      verdict: won ? 'exited-early-WINNER' : 'exited-early-LOSS',
      reason: won
        ? 'you exited BEFORE the target that the plan then reached - the early exit is the cost being measured'
        : 'you cut it early and it kept going against you - the cut was lucky or skilled, but it was not the plan',
    });
  }

  return Object.assign({}, base, { verdict: 'pending', reason: 'taken, but the exit cannot be classified from the supplied fields' });
}

// The CARD BODY, for the folded verdict card in chat. describe() is the
// headline; this is what opens under it — the reason, the measured cost, and
// the ONE thing the verdict teaches. Pure: every field it reads exists on the
// verdict object, and it never invents a dollar figure that is not there.
function cardDetail(v) {
  const lines = ['VERDICT: ' + (v.verdict || 'pending')];
  if (v.playbook || v.tf) lines.push('Signal: ' + (v.playbook || '?') + (v.tf ? ' ' + v.tf : ''));
  if (v.reason) lines.push('Why: ' + v.reason);
  if (v.exitPnlUsd != null) lines.push('Your exit: $' + Number(v.exitPnlUsd).toFixed(2));
  if (v.leftOnTableUsd != null && v.leftOnTableUsd > 0) lines.push('Left on the table: $' + Number(v.leftOnTableUsd).toFixed(2));
  const teach = {
    'skipped-WINNER': 'What it teaches: the skip, not the plan, is what failed. The signal fired, the plan reached target, and the only missing piece was being in it.',
    'exited-early-WINNER': 'What it teaches: the entry was right and the exit left money. The cost is the difference between your exit and the target the plan priced.',
    'followed-plan-WIN': 'What it teaches: nothing to fix. This is the behaviour to repeat — taken and held as planned.',
    'skipped-LOSER': 'What it teaches: a skip that saved money. Reinforce whatever discipline produced it; not every signal deserves the account.',
    'exited-early-LOSS': 'What it teaches: an unplanned cut that worked out. Count the saved dollars once — do not promote the unplanned part into a method.',
    'followed-plan-LOSS': 'What it teaches: the plan lost honestly. If anything needs fixing it is the plan, not the way it was followed.',
  }[v.verdict];
  if (teach) lines.push(teach);
  lines.push('Advisory only — this card cannot place, size, stop or close anything.');
  return lines.join('\n');
}

// The chat line. The skipped-WINNER case leads with the dollar figure when it
// is known, because THAT is the number that changes behaviour.
function describe(v, opts) {
  const o = opts || {};
  const name = (o.playbookLabel || 'Playbook') + (v.playbook ? ' ' + v.playbook : '') + (v.tf ? ' ' + v.tf : '');
  const left = v.leftOnTableUsd != null ? ' — you left $' + Number(v.leftOnTableUsd).toFixed(2) + ' on the table' : '';
  const pnl = v.exitPnlUsd != null ? ' (your exit: $' + Number(v.exitPnlUsd).toFixed(2) + ')' : '';
  switch (v.verdict) {
    case 'skipped-WINNER': return '📉 ' + name + ' — NOT taken as per plan. It went on to hit its target' + left + '. This is the skipped-trade lesson.';
    case 'exited-early-WINNER': return '⚠️ ' + name + ' — taken, but you exited before the target it later reached' + left + pnl + '.';
    case 'followed-plan-WIN': return '✅ ' + name + ' — taken and held to target. The plan paid as priced.';
    case 'skipped-LOSER': return '✅ ' + name + ' — you skipped it, and it would have LOST. Good skip.';
    case 'exited-early-LOSS': return 'ℹ️ ' + name + ' — cut early; it kept losing. Not the plan, but no harm done' + pnl + '.';
    case 'followed-plan-LOSS': return '🟥 ' + name + ' — taken, held, and the plan lost. The honest loss.';
    default: return '… ' + name + ' — ' + (v.reason || 'no verdict yet');
  }
}

module.exports = { verdictFor, describe, cardDetail };
