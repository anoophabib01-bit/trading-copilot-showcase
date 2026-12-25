'use strict';
// core/funded-goal.js - what a funded account must do to reach a payout, by firm (2026-11-20).
//
// Anoop: Cleared -> Funded starts "a new account in funded stage and the target is to reach payout as per the
// firm's rules". Only the firm rules the app has actually recorded, with a source, are used:
//   LucidFlex (knowledge/lucidflex.json, checked 2026-11-03): 5 trading days each of at least the size's
//     minimum day profit; then up to 50% of profit can be withdrawn, at most the size's payout cap.
// Any other firm falls back to the app's general funded target (pp-state PROFILES payoutTarget) and says so,
// so a recorded rule and a placeholder never look the same. Pure.

const lucid = require('../knowledge/lucidflex.json');

const usd = (n) => '$' + Math.round(Number(n)).toLocaleString('en-US');

/**
 * @param {{firm?:string, start:number, generalTarget?:number|null}} o
 * @returns {{source:'firm'|'general', firm:string|null, target:number|null, days:number|null, minDay:number|null,
 *            payoutMax:number|null, text:string, ref:string|null}}
 */
function fundedGoal(o) {
  const firm = String((o && o.firm) || '');
  const start = Number(o && o.start);
  if (/^lucid/i.test(firm)) {
    const s = lucid.sizes[String(start)];
    if (s) {
      return {
        source: 'firm', firm: 'Lucid Trading', target: null, days: 5, minDay: s.minDayProfit, payoutMax: s.payoutMax,
        text: '5 trading days of at least ' + usd(s.minDayProfit) + ' profit each; then you can withdraw up to 50% of profit, at most ' + usd(s.payoutMax) + ' (LucidFlex, checked ' + lucid.checkedOn + ').',
        ref: ((lucid.facts || []).find((f) => f.topic === 'payout') || {}).source || null,
      };
    }
  }
  const target = Number(o && o.generalTarget);
  return {
    source: 'general', firm: firm || null, target: Number.isFinite(target) && target > 0 ? target : null, days: null, minDay: null, payoutMax: null,
    text: (Number.isFinite(target) && target > 0 ? 'Reach ' + usd(target) + '. ' : '')
      + 'This is the app\'s general funded target: ' + (firm ? firm + '\'s' : 'your firm\'s') + ' own payout rules are not recorded in the app yet, so check them in the firm\'s dashboard.',
    ref: null,
  };
}

module.exports = { fundedGoal };
