'use strict';
// core/comeback.js - the Comeback board (2026-11-20, approved by Anoop).
//
// The Accounts tab used to show a family tree, a payout split and a "Body or better" gate. None of it answered the
// one question a trader who has paid for 21 accounts has: how do I get that money back, and what keeps stopping me?
// This builds the answer from records the desk already holds:
//   debt    what the accounts cost, what payouts returned, what is left
//   pace    how often a new account is bought, and what that costs a month
//   habits  the three mistakes that cost the most across EVERY account (the lifetime record, which counts each
//           trade and day once), each with a live clean-day streak on the account being traded now
//   gate    "earn the next account": every streak held for GATE_DAYS traded days, or the fees recovered.
//           It is advice on the screen, never a lock.
// The mistake names and costs come from account-lessons.js, so the board, the breach message and the daily
// reminder all say the same thing. Pure: no disk, no clock.

const lessons = require('../renderer/design/ui_kits/payoutpartner/account-lessons.js');

const GATE_DAYS = 10;
const HABITS = 3;

// What each mistake is called on the board.
const TITLE = {
  'giveback': 'Giving back a green day',
  'size-up-into-loss': 'Sizing up while losing',
  'traded-past-3-losses': 'Trading past three losses',
  'added-to-loser': 'Adding to a losing trade',
  'no-stop': 'Trading without a stop',
  'oversize': 'Trading over your size cap',
  'revenge': 'Re-entering right after a loss',
  'out-of-window': 'Trading outside your hours',
  'hold-exceeded': 'Holding past your max time',
};
// How a traded day shows each mistake: a flag on one of its trades, or a field of its day row.
const DAY_FIELD = { 'size-up-into-loss': 'sizedUpIntoLoss', 'traded-past-3-losses': 'tradedPast3Losses' };

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const dayMs = (iso) => Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z');
const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / 864e5);

function brokeOn(key, rows, grRow) {
  if (key === 'giveback') return !!grRow && num(grRow.peak) > 0 && num(grRow.pnl) < 0;
  if (DAY_FIELD[key]) return !!(grRow && grRow[DAY_FIELD[key]]);
  return (rows || []).some((t) => Array.isArray(t && t.flags) && t.flags.includes(key));
}

/** Clean traded days in a row on the current account, newest first, and the last day the habit was broken. */
function streak(key, trades, gr) {
  const byDate = {};
  (Array.isArray(gr) ? gr : []).forEach((d) => { if (d && d.date) byDate[d.date] = d; });
  const dates = Array.from(new Set(Object.keys(trades || {}).filter((d) => (trades[d] || []).length).concat(Object.keys(byDate)))).sort().reverse();
  let n = 0;
  for (const d of dates) {
    if (brokeOn(key, (trades || {})[d], byDate[d])) return { days: n, lastBroken: d, traded: dates.length };
    n += 1;
  }
  return { days: n, lastBroken: null, traded: dates.length };
}

function pace(fees, today) {
  const rows = (Array.isArray(fees) ? fees : []).filter((f) => f && /^\d{4}-\d{2}-\d{2}/.test(String(f.date || ''))).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const lasted = {};
  rows.forEach((f, i) => { if (f.id) lasted[f.id] = i < rows.length - 1 ? { days: daysBetween(f.date, rows[i + 1].date), toNext: true } : { days: Math.max(0, daysBetween(f.date, today)), toNext: false }; });
  if (rows.length < 2) return { everyDays: null, perMonth: null, first: rows[0] ? rows[0].date.slice(0, 10) : null, lasted };
  const span = daysBetween(rows[0].date, rows[rows.length - 1].date);
  const spent = rows.reduce((a, f) => a + num(f.cost), 0);
  return {
    everyDays: span > 0 ? Math.round(span / (rows.length - 1)) : null,
    perMonth: span >= 30 ? Math.round(spent / (span / 30.44)) : null,
    first: rows[0].date.slice(0, 10), lasted,
  };
}

/**
 * @param {object} o  { fees, payouts, lifetimeTrades, lifetimeDays, activeTrades, activeGr, today, payoutMax, accountName }
 */
function build(o) {
  const i = o || {};
  const fees = Array.isArray(i.fees) ? i.fees : [];
  const payouts = Array.isArray(i.payouts) ? i.payouts : [];
  const spent = Math.round(fees.reduce((a, f) => a + num(f.cost), 0) * 100) / 100;
  const recovered = Math.round(payouts.reduce((a, p) => a + num(p.amount), 0) * 100) / 100;
  const left = Math.max(0, Math.round((spent - recovered) * 100) / 100);
  const count = (s) => fees.filter((f) => f.status === s).length;
  const debt = {
    spent, recovered, left, pct: spent > 0 ? Math.min(100, Math.round(recovered / spent * 100)) : 0,
    accounts: fees.length, blown: count('blown'), passed: count('passed') + count('funded') + count('paid_out'), active: count('active') + count('funded'),
    payoutMax: num(i.payoutMax) > 0 ? num(i.payoutMax) : null,
  };

  const byFirm = {};
  fees.forEach((f) => { const k = String(f.firm || '—'); const x = byFirm[k] || (byFirm[k] = { firm: k, accounts: 0, cost: 0, passed: 0 }); x.accounts += 1; x.cost += num(f.cost); if (f.status === 'passed' || f.status === 'funded' || f.status === 'paid_out') x.passed += 1; });
  const firms = Object.values(byFirm).map((x) => Object.assign(x, { cost: Math.round(x.cost * 100) / 100 })).sort((a, b) => b.cost - a.cost);

  const all = lessons.summarize(i.lifetimeTrades, i.lifetimeDays, {});
  const habits = all.mistakes.slice(0, HABITS).map((m) => {
    const s = streak(m.key, i.activeTrades, i.activeGr);
    return { key: m.key, title: TITLE[m.key] || m.label, label: m.label, count: m.count, unit: m.unit, usd: m.usd, streak: s.days, lastBroken: s.lastBroken, traded: s.traded };
  });

  const minStreak = habits.length ? Math.min.apply(null, habits.map((h) => h.streak)) : 0;
  const gate = {
    need: GATE_DAYS, have: Math.min(GATE_DAYS, minStreak),
    open: debt.pct >= 100 || (habits.length > 0 && minStreak >= GATE_DAYS),
    by: debt.pct >= 100 ? 'recovered' : (habits.length > 0 && minStreak >= GATE_DAYS ? 'streaks' : null),
  };

  return {
    account: i.accountName || null, debt, pace: pace(fees, i.today), firms, habits, gate,
    record: { trades: all.trades, days: all.days, cleanTrades: all.cleanTrades, cleanNet: all.cleanNet },
  };
}

module.exports = { build, streak, pace, GATE_DAYS };
