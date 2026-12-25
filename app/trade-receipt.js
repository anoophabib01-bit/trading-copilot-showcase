'use strict';
const SW = require('./size-words'); // F1: default symbol from the market profile
const { isNotSet, limitText } = require('./user-rulebook'); // a cloud rule the trader has not set is not a kept check
// ── Trade receipt (2026-11-03) ──────────────────────────────────────────────
// The card shown the moment a trade closes: the result, a ✓/✗ for each of the
// trader's own rules, one if-then plan for the worst miss, and whether the
// last plan they committed to held. Built in code, no AI: it is the same
// shared trade row every agent reads, checked against the active style's
// rules. Warn-only. A check that can't be decided is null (unknown), never a
// pass. Nothing here ever suggests taking a trade.

const money = (n) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const dur = (s) => { const m = Math.floor(s / 60), r = s % 60; return m ? m + 'm ' + String(r).padStart(2, '0') + 's' : r + 's'; };
const root = (sym) => String(sym || '').replace(/^.*:/, '').replace(/[A-Z]\d{1,2}!?$|1!$/, '') || SW.defaultSymbol();

// Worst first: this order picks the one plan the card suggests.
const ORDER = ['stop', 'addedToLoser', 'dayStop', 'perTradeStop', 'window', 'tradesDay', 'tradesSession', 'break', 'size', 'hold'];

function planOptions(id, rules) {
  const cap = rules.sizeCap, day = rules.tradesPerDay, ses = rules.tradesPerSession;
  const stop = rules.dayStop && rules.dayStop.eval;
  const P = {
    stop: ['IF I am in a trade, THEN a stop is working on the account before I do anything else.', 'IF my order has no bracket, THEN I add the stop before I enter.'],
    addedToLoser: ['IF a trade goes against me, THEN I do not add; I let my stop do its job.', 'IF I want to add, THEN only when the trade is already in profit.'],
    dayStop: ['IF I am down ' + money(-(stop || 0)) + ' today, THEN I close the platform for the day.', 'IF I hit my day stop, THEN I write one line in the journal and stop.'],
    perTradeStop: ['IF a trade reaches my per-trade stop, THEN I exit, with no moving the stop.', 'IF I enter, THEN my stop is sized so the loss is at most ' + money(-(rules.perTradeMaxLoss || 0)) + '.'],
    window: ['IF it is outside my trading window, THEN the chart stays closed.', 'IF I see a setup outside my window, THEN I write it down instead of taking it.'],
    tradesDay: ['IF I have taken ' + day + ' trades today, THEN I am done for the day.', 'IF I reach my trade limit, THEN I close the platform, win or lose.'],
    tradesSession: ['IF I have taken ' + ses + ' trades this session, THEN I wait for the next session.', 'IF the session limit is reached, THEN I review instead of trading.'],
    break: ['IF a trade closes, THEN I take my full ' + limitText(rules, 'cooldownMinutes', (v) => Number(v) || 0) + '-minute break before the next one.', 'IF I feel the urge to re-enter fast, THEN I stand up and reset first.'],
    size: ['IF I want more size, THEN I stay at my cap of ' + cap + '.', 'IF I am tempted to size up, THEN I take my normal size or no trade.'],
    hold: ['IF a trade is past my max hold, THEN I close it.', 'IF it has not worked in time, THEN the thesis is wrong and I exit.'],
  };
  return P[id] || [];
}

function buildChecks(row, rules, dayRows, sessionRows) {
  const flags = Array.isArray(row.flags) ? row.flags : [];
  const pnlKnown = row.pnlUnknown !== true && Number.isFinite(Number(row.pnl)) && row.pnl !== null;
  const sorted = (dayRows || []).slice().sort((a, b) => a.t - b.t);
  const idx = sorted.findIndex((r) => r.t === row.t && r.x === row.x);
  const countToHere = idx >= 0 ? idx + 1 : sorted.length;
  const sesSorted = (sessionRows || []).slice().sort((a, b) => a.t - b.t);
  const sesIdx = sesSorted.findIndex((r) => r.t === row.t && r.x === row.x);
  const sesCount = sesIdx >= 0 ? sesIdx + 1 : null;
  const prev = idx > 0 ? sorted[idx - 1] : null;
  const dayPnl = sorted.slice(0, countToHere).reduce((a, r) => a + (Number.isFinite(Number(r.pnl)) && r.pnl !== null ? Number(r.pnl) : 0), 0);
  const dayStop = rules.dayStop && Number(rules.dayStop.eval);
  const gapMin = prev ? (row.t - prev.x) / 60000 : null;
  const breakApplies = prev && (!rules.cooldownAfterLossOnly || Number(prev.pnl) < 0);
  // A rule the trader has not set (cloud desk) is no check at all: ok null and notSet, which the receipt and the
  // scorecard leave out. Its label says "not set", never the off value (1e9) the checks hold.
  const ns = (k) => isNotSet(rules, k);
  const unset = (c) => Object.assign(c, { ok: null, notSet: true });
  const checks = [
    { id: 'window', label: 'Inside your trading window', ok: !flags.includes('out-of-window') },
    { id: 'stop', label: 'Stop working on the account', ok: row.stopWorked === true ? true : row.stopWorked === false ? false : null,
      detail: row.stopWorked === false ? 'no stop for ' + dur(Number(row.noStopSec) || Number(row.hold) || 0) : row.stopWorked == null ? 'could not read the orders' : null },
    { id: 'addedToLoser', label: 'Did not add to a loser', ok: row.addedToLoser === true ? false : row.addedToLoser === false ? true : null },
    ns('sizeCap') ? unset({ id: 'size', label: 'Size ' + row.size + ' (cap not set)' })
      : { id: 'size', label: 'Size ' + row.size + ' of ' + limitText(rules, 'sizeCap'), ok: rules.sizeCap != null ? Number(row.size) <= Number(rules.sizeCap) : null },
    ns('maxHoldSeconds') ? unset({ id: 'hold', label: 'Held ' + dur(Number(row.hold) || 0) + ' (max not set)' })
      : { id: 'hold', label: 'Held ' + dur(Number(row.hold) || 0) + ' (max ' + dur(Number(rules.maxHoldSeconds) || 0) + ')', ok: rules.maxHoldSeconds ? Number(row.hold) <= Number(rules.maxHoldSeconds) : null },
    ns('tradesPerDay') ? unset({ id: 'tradesDay', label: 'Trade ' + countToHere + ' today (limit not set)' })
      : { id: 'tradesDay', label: 'Trade ' + countToHere + ' of ' + limitText(rules, 'tradesPerDay') + ' today', ok: rules.tradesPerDay ? countToHere <= Number(rules.tradesPerDay) : null },
    sesCount && ns('tradesPerSession') ? unset({ id: 'tradesSession', label: 'Trade ' + sesCount + ' this session (limit not set)' })
      : { id: 'tradesSession', label: sesCount ? 'Trade ' + sesCount + ' of ' + limitText(rules, 'tradesPerSession') + ' this session' : 'Not in a session', ok: sesCount && rules.tradesPerSession ? sesCount <= Number(rules.tradesPerSession) : (sesCount ? null : true) },
    prev && ns('cooldownMinutes') ? unset({ id: 'break', label: 'Break before this trade: ' + Math.max(0, Math.round(gapMin)) + ' min (rule not set)' })
      : { id: 'break', label: prev ? 'Break before this trade: ' + Math.max(0, Math.round(gapMin)) + ' min (rule ' + limitText(rules, 'cooldownMinutes') + ')' : 'First trade today', ok: breakApplies ? gapMin >= Number(rules.cooldownMinutes || 0) : true },
    ns('perTradeMaxLoss') ? unset({ id: 'perTradeStop', label: 'Loss within your per-trade stop (not set)' })
      : { id: 'perTradeStop', label: 'Loss within your per-trade stop', ok: pnlKnown && rules.perTradeMaxLoss ? Number(row.pnl) > -Number(rules.perTradeMaxLoss) : null },
    ns('dayStop.eval') ? unset({ id: 'dayStop', label: 'Day within your day stop (not set)' })
      : { id: 'dayStop', label: 'Day within your day stop', ok: dayStop ? dayPnl > -dayStop : null },
  ];
  return checks;
}

function gradePlan(plan, checks) {
  const c = checks.find((x) => x.id === plan.checkId);
  return c ? c.ok : null;
}

function buildReceipt(o) {
  const row = o.row || {};
  const rules = o.rules || {};
  const checks = buildChecks(row, rules, o.dayRows, o.sessionRows);
  const pnlKnown = row.pnlUnknown !== true && Number.isFinite(Number(row.pnl)) && row.pnl !== null;
  const failed = ORDER.filter((id) => (checks.find((c) => c.id === id) || {}).ok === false);
  const worst = failed[0] || null;
  const options = worst ? planOptions(worst, rules) : [];
  const before = (o.plans || []).filter((p) => p && p.committedAt != null && p.committedAt < row.t).sort((a, b) => b.committedAt - a.committedAt);
  const last = before[0] || null;
  return {
    id: 'r-' + row.t + '-' + row.x,
    closedAt: row.x, style: row.style || rules.style || 'standard',
    side: row.side, size: row.size, symbol: row.symbol,
    pnl: pnlKnown ? Number(row.pnl) : null,
    holdSec: Number(row.hold) || 0,
    // 2026-11-04 Scorecard: the day rollup's own grade for this row (A to D), shown as the hero.
    grade: typeof row.g === 'string' ? row.g : null,
    limits: { perTradeMaxLoss: rules.perTradeMaxLoss != null && !isNotSet(rules, 'perTradeMaxLoss') ? Number(rules.perTradeMaxLoss) : null },
    headline: String(row.side || '?') + ' ' + row.size + ' ' + root(row.symbol) + ' · ' + (pnlKnown ? money(Number(row.pnl)) : 'P&L not read yet') + ' · ' + dur(Number(row.hold) || 0),
    checks,
    suggestedPlan: worst ? { checkId: worst, text: options[0] } : null,
    planOptions: options,
    lastPlan: last ? { id: last.id, text: last.text, checkId: last.checkId, held: gradePlan(last, checks) } : null,
  };
}

function keptRecord(graded) {
  const decided = (graded || []).filter((g) => g && (g.held === true || g.held === false));
  return { kept: decided.filter((g) => g.held === true).length, of: decided.length };
}

// The saved day row for ONE close: exit within a minute and the same size. 2026-11-23 (R7 finding 16): on a
// hedging account two 1-lot XAUUSD trades closed in the same second (-366.00 and -394.00); both closes matched the
// first row, so the chat showed the -$366 card twice and never the -$394 one. When several rows match, the one whose
// P&L is closest to this close's P&L is the right one. P&L only breaks a tie: a single match is used as before, and a
// close with no P&L keeps the first match.
function pickReceiptRow(rows, record) {
  const exitAt = Number(record.exitAt != null ? record.exitAt : record.at);
  const hits = (Array.isArray(rows) ? rows : []).filter((r) => Math.abs(Number(r.x) - exitAt) < 60 * 1000 && Number(r.size) === Number(record.size));
  const pnl = Number(record.pnl);
  if (hits.length < 2 || !Number.isFinite(pnl)) return hits[0];
  return hits.reduce((best, r) => (Math.abs(Number(r.pnl) - pnl) < Math.abs(Number(best.pnl) - pnl) ? r : best));
}

module.exports = { buildReceipt, buildChecks, planOptions, keptRecord, pickReceiptRow, ORDER };
