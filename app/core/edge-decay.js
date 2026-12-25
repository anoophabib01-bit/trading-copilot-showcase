'use strict';
// core/edge-decay.js - has a way of trading stopped paying? (2026-11-20)
//
// expectancy.js says what each tag has paid over the whole record. Nothing compares the latest
// trades with the record before them, so a setup that paid for two months and has lost for two
// weeks still reads as a paying setup. This compares the last RECENT decided trades with every
// decided trade before them, for the whole account and for each playbook with enough trades.
//
// Money is per contract, never per trade: across sizes, per-trade P&L measures how big the bet
// was (the same rule as expectancy.js and week-rollup.js).
//
// Verdicts, strictest first:
//   insufficient  fewer than RECENT + MIN_BASE decided trades. No finding.
//   no-edge       the earlier record did not pay either, so there is no edge to lose.
//   decayed       the earlier record paid, the recent trades lose, and even the top of the
//                 recent win rate's Wilson interval is below the earlier win rate.
//   weaker        the earlier record paid and the recent trades lose, but the sample cannot
//                 separate that from an ordinary losing run.
//   holding       the recent trades still pay.
// Pure.

const { wilson } = require('../drift-edge');

const RECENT = 15;
const MIN_BASE = 20;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

function stats(rows) {
  const wins = rows.filter((t) => t.pnl > 0).length;
  const perContract = rows.reduce((a, t) => a + t.pnl / t.size, 0) / rows.length;
  return { n: rows.length, wins, winRate: wins / rows.length, perContract, interval: wilson(wins, rows.length) };
}

function judge(rows) {
  const decided = (Array.isArray(rows) ? rows : [])
    .filter((t) => t && fin(t.pnl) && t.pnl !== 0 && fin(t.size) && t.size > 0 && fin(t.t))
    .sort((a, b) => a.t - b.t);
  if (decided.length < RECENT + MIN_BASE) return { verdict: 'insufficient', n: decided.length, need: RECENT + MIN_BASE };
  const recent = stats(decided.slice(-RECENT));
  const base = stats(decided.slice(0, -RECENT));
  let verdict;
  if (!(base.perContract > 0)) verdict = 'no-edge';
  else if (recent.perContract > 0) verdict = 'holding';
  else verdict = recent.interval.hi < base.winRate ? 'decayed' : 'weaker';
  return { verdict, n: decided.length, recent, base };
}

function money(n) { return (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
const pct = (v) => Math.round(v * 100) + '%';

function line(label, j, unit) {
  if (j.verdict === 'insufficient') return label + ': not enough decided trades to compare yet (' + j.n + ' of ' + j.need + ').';
  const fig = 'last ' + j.recent.n + ' trades ' + money(j.recent.perContract) + ' per ' + unit + ' at ' + pct(j.recent.winRate)
    + ' wins, against ' + money(j.base.perContract) + ' at ' + pct(j.base.winRate) + ' over the ' + j.base.n + ' before';
  if (j.verdict === 'decayed') return label + ' has stopped paying: ' + fig + '. The drop is larger than an ordinary losing run explains.';
  if (j.verdict === 'weaker') return label + ' is losing lately: ' + fig + '. This could still be an ordinary losing run.';
  if (j.verdict === 'no-edge') return label + ' did not pay before either: ' + fig + '.';
  return label + ' is still paying: ' + fig + '.';
}

/**
 * { all, playbooks: [{ playbook, ...judge }], lines } - playbooks only where there is enough to compare.
 * `unit` is the market's own word for one unit of size (market-profile.js sizeUnit(1)): the lines never name it themselves.
 */
function edgeDecay(tradeRows, unit) {
  const u = unit || 'unit';
  const rows = Array.isArray(tradeRows) ? tradeRows : [];
  const all = judge(rows);
  const byPlaybook = {};
  rows.forEach((t) => { if (t && t.playbook) (byPlaybook[t.playbook] = byPlaybook[t.playbook] || []).push(t); });
  const playbooks = Object.keys(byPlaybook).sort()
    .map((p) => Object.assign({ playbook: p }, judge(byPlaybook[p])))
    .filter((j) => j.verdict !== 'insufficient');
  const lines = [line('Your trading overall', all, u)].concat(playbooks.map((j) => line('Playbook ' + j.playbook, j, u)));
  return { all, playbooks, lines };
}

module.exports = { edgeDecay, judge, RECENT, MIN_BASE };
