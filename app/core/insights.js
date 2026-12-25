'use strict';
// core/insights.js - the Review tab's Summary, Survival math, Red days and the left
// panel's consistency line. Ported from Classic's ins* blocks (renderer/app.js).
// Pure: it reads nothing and writes nothing. Warnings only; nothing here stops a trade.
const doctrine = require('../prop-firm-doctrine');
const accountOdds = require('./account-odds');
const edgeDecay = require('./edge-decay');

const MIN_DECIDED_TRADES = 20;
const SUMMARY_DAYS = 7;
const CAUSE_TEXT = {
  'TAIL-LOSS': 'one trade ate the day',
  GIVEBACK: 'won, then gave it back',
  OVERSIZE: 'size over the cap did the damage',
  REVENGE: 're-entries after a loss did the damage',
  OVERTRADE: 'too many trades did the damage',
  GRIND: 'small losses added up',
};
const CAUSE_ADVICE = {
  'TAIL-LOSS': ['Keep every trade inside your per-trade stop', 'Hold a loser and hope'],
  GIVEBACK: ['Finish the day at a 50% retrace of your peak', 'Keep trading after a strong peak'],
  OVERSIZE: ['Stay at your size cap', 'Size up while red'],
  REVENGE: ['Take the full cooldown after a loss', 'Re-enter to win it back'],
  OVERTRADE: ['Stop at your max trades', 'Trade past your plan'],
  GRIND: ['Take only your planned setups', 'Force a trade in a slow market'],
};

function money(n) { return (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }

function classifyRedDay(r, rules) {
  if (!r || r.pnl >= 0) return null;
  const R = rules || {};
  const maxLoss = R.perTradeMaxLoss || 200;
  const gb = R.giveback || { armAtProfit: 400, retracePct: 50 };
  if (r.worst !== undefined && r.worst <= -maxLoss && Math.abs(r.worst) >= Math.abs(r.pnl) * 0.5) return 'TAIL-LOSS';
  if (r.peak !== undefined && r.peak >= gb.armAtProfit && r.giveback >= r.peak * (gb.retracePct / 100)) return 'GIVEBACK';
  if (r.over > 0) return 'OVERSIZE';
  if ((r.revenge || 0) >= 3 || (r.flips || 0) >= 2) return 'REVENGE';
  if ((r.n || 0) > (R.scorerTradesPerDayLimit || 20)) return 'OVERTRADE';
  if (r.worst !== undefined && r.worst <= -maxLoss) return 'TAIL-LOSS';
  return 'GRIND';
}

// Rule adherence 40, risk 30, edge 20, process 10: Classic's computeDayScore.
function dayScore(r, rules, checklistDates) {
  if (!r || r.disc === undefined) return null;
  const R = rules || {};
  const maxLoss = R.perTradeMaxLoss || 200;
  const gb = R.giveback || { armAtProfit: 400, retracePct: 50 };
  const adherence = Math.max(0, Math.min(100, r.disc || 0));
  let risk = 100;
  if (r.worst !== undefined && r.worst <= -maxLoss) risk -= 50;
  if (r.peak !== undefined && r.peak >= gb.armAtProfit && r.giveback >= r.peak * (gb.retracePct / 100)) risk -= 50;
  let edge = 50;
  const won = (r.wins || 0) * (r.avgWin || 0), lost = (r.losses || 0) * Math.abs(r.avgLoss || 0);
  if (lost > 0) edge = Math.max(0, Math.min(100, (won / lost) * 50));
  else if (won > 0) edge = 100;
  const process = checklistDates && checklistDates.has(r.date) ? 100 : 0;
  return Math.round(0.4 * adherence + 0.3 * Math.max(0, risk) + 0.2 * edge + 0.1 * process);
}

function redDays(days, rules) {
  const reds = days.filter(d => d.pnl < 0);
  const byCause = {};
  reds.forEach(d => {
    const c = classifyRedDay(d, rules);
    byCause[c] = byCause[c] || { cause: c, n: 0, usd: 0, text: CAUSE_TEXT[c] };
    byCause[c].n += 1;
    byCause[c].usd += d.pnl;
  });
  const rows = Object.values(byCause).sort((a, b) => a.usd - b.usd).map(x => ({ ...x, usd: Math.round(x.usd) }));
  return { total: reds.length, rows };
}

function summary(days, rules, checklistDates, toTarget) {
  if (!days.length) return null;
  const range = days.slice(-SUMMARY_DAYS);
  const net = range.reduce((a, d) => a + d.pnl, 0);
  const green = range.filter(d => d.pnl > 0).length;
  const lines = [range.length + ' day' + (range.length === 1 ? '' : 's') + ' logged · net ' + money(net) + ' · ' + green + ' green.'];
  const red = redDays(range, rules), top = [...red.rows].sort((a, b) => b.n - a.n)[0];
  if (top) lines.push('Most red days: ' + top.cause + ' (' + top.n + ' of ' + red.total + '). ' + top.text[0].toUpperCase() + top.text.slice(1) + '.');
  const weakGreen = range.filter(d => { const s = dayScore(d, rules, checklistDates); return d.pnl > 0 && s != null && s < 55; }).length;
  if (weakGreen) lines.push(weakGreen + ' green day' + (weakGreen === 1 ? '' : 's') + ' came from a weak process. Do not learn from the payment.');
  else if (toTarget != null && toTarget > 0) lines.push(money(toTarget) + ' to target.');
  const advice = top ? CAUSE_ADVICE[top.cause] : ['Follow your plan', 'Add risk to speed things up'];
  return { lines, do: advice[0], dont: advice[1] };
}

function survival(tradeRows, rules, pack, dayStop) {
  const decided = tradeRows.filter(t => Number(t.pnl) > 0 || Number(t.pnl) < 0).length;
  const measured = doctrine.winRateFromRows(tradeRows, MIN_DECIDED_TRADES);
  const stop = Number(rules && rules.perTradeMaxLoss) || null;
  const dayLimit = Number(dayStop) || null;
  const drawdown = Number(pack && pack.drawdown && pack.drawdown.amount) || null;
  return {
    decided, minDecided: MIN_DECIDED_TRADES,
    winRate: measured ? measured.winRate : null,
    streak4: measured ? doctrine.streakRisk(measured.winRate, 4) : null,
    stop, dayLimit, drawdown,
    stopsToDay: stop && dayLimit ? Math.ceil(dayLimit / stop) : null,
    stopsToDrawdown: stop && drawdown ? Math.ceil(drawdown / stop) : null,
  };
}

// Best day as a share of total profit, on the active pack's own limit. Null when the
// pack has no consistency rule. No profit yet is reported as such, never as 0%.
function consistency(days, pack) {
  const limit = Number(pack && pack.consistency && pack.consistency.pct);
  if (!(limit > 0)) return null;
  const total = days.reduce((a, d) => a + d.pnl, 0);
  const best = days.reduce((a, d) => Math.max(a, d.pnl), 0);
  if (!(best > 0)) return { limit, noGreenDay: true };
  if (!(total > 0)) return { limit, best: Math.round(best), pct: null };
  return { limit, best: Math.round(best), pct: Math.round(best / total * 100) };
}

// The chance of reaching the target before the floor, and what today's profit is worth, from the
// account's own closed days (account-odds.js). o.account = { balance, floor, target, trail }.
// The state is rebuilt far more often than these inputs change, and a replay is thousands of runs,
// so the last answer is kept and reused while the inputs are the same.
let oddsMemo = { key: null, value: null };
function odds(days, account, today, todayPnl) {
  if (!account) return null;
  const input = Object.assign({}, account, { dayNets: days.filter(d => d.date !== today).map(d => d.pnl) });
  const key = JSON.stringify([input, todayPnl]);
  if (oddsMemo.key === key) return oddsMemo.value;
  const result = accountOdds.accountOdds(input);
  const lever = result ? accountOdds.todayLever(input, todayPnl) : null;
  const value = result ? { ...result, lever, lines: accountOdds.oddsLines(result, lever) } : null;
  oddsMemo = { key, value };
  return value;
}

function buildInsights(o) {
  const days = [...(o.days || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return {
    summary: summary(days, o.rules, o.checklistDates, o.toTarget),
    survival: survival(o.tradeRows || [], o.rules, o.pack, o.dayStop),
    odds: odds(days, o.account, o.today, o.todayPnl),
    edge: edgeDecay.edgeDecay(o.tradeRows || [], o.sizeUnit),
    redDays: redDays(days, o.rules),
    consistency: o.stage === 'EVAL' ? consistency(days, o.pack) : null,
  };
}

module.exports = { buildInsights, classifyRedDay, dayScore, redDays, summary, survival, consistency, odds };
