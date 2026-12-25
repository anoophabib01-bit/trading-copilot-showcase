'use strict';
/* ── trade-ledger.js — every trade taken, counted, in R (2026-09-22) ──────────
 *
 * (Anoop: 'keep a count of total number of trades taken in the whole process
 *  along with risk to reward.')
 *
 * WHY R AND NOT DOLLARS
 * A P&L total cannot answer 'was this a good trade' — a 4-contract win and a
 * 1-contract win look different for reasons that have nothing to do with the
 * decision. R normalises by the risk actually taken, so a trade is judged
 * against what it put at stake: +2R is the target hit, -1R is the stop hit,
 * and the number survives a size change, a different instrument and a different
 * account. That is the only form in which trades taken across a whole process
 * can honestly be averaged together.
 *
 * RISK COMES FROM THE PLAN, NOT FROM THE OUTCOME. The stop distance is what was
 * AT STAKE when the trade was taken; deriving it after the fact from how far
 * price moved would make every trade look like it risked whatever it happened
 * to do. So `riskPoints` is read from the row's own plan, and a row without one
 * is reported as unmeasurable rather than given a made-up denominator.
 *
 * PURE. No fs, no clock. Unit-tested in test/trade-ledger.test.js.
 */

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean' || Array.isArray(v) || typeof v === 'object') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Convert a folded BROKER round trip into a ledger row. Pure.
 *
 * A round trip carries no PLAN, so it has no stop to divide by and the row is
 * counted but stays UNMEASURED. Inventing a risk figure from what price did
 * would make every such trade look like it risked exactly what it earned — the
 * one thing this module exists to avoid.
 *
 * `origin` comes from order-origin.js: 'app' when the app submitted the opening
 * order, otherwise 'anoop'. It defaults to 'anoop' because that is the honest
 * answer when nobody knows, and because attributing his trade to the machine is
 * the error that corrupts the comparison.
 */
function fromRoundTrip(r, plan) {
  const row = r || {};
  const p = plan || {};
  const side = String(row.side || '').toUpperCase();
  const entry = num(row.entry);
  const exit = num(row.exit);
  let points = null;
  if (entry != null && exit != null) points = (side === 'SHORT') ? (entry - exit) : (exit - entry);
  // The stop comes from the PLACED ORDER that opened this round trip, when one
  // is known. That is a real plan the app held at the time — not a number
  // derived from what price did — so the row becomes measurable in R.
  const stop = num(p.stopPrice);
  const riskPoints = (stop != null && entry != null && Math.abs(entry - stop) > 0)
    ? Math.abs(entry - stop) : null;
  return {
    playbook: row.playbook != null ? row.playbook : null,
    day: row.day != null ? row.day : null,
    outcome: points == null ? null : (points > 0 ? 'win' : (points < 0 ? 'loss' : 'scratch')),
    contracts: num(row.size),
    entry: entry, stop: stop, target: num(p.targetPrice), exit: exit,
    riskPoints: riskPoints,
    points: points,
    origin: (row.placedBy === 'app' || plan) ? 'app' : 'anoop',
  };
}

/**
 * Risk in points for one row: the plan's own figure when it has one, else the
 * planned entry-to-stop distance, else null. Pure.
 */
function riskPointsFor(row) {
  const r = row || {};
  const planned = num(r.riskPoints);
  if (planned != null && planned > 0) return planned;
  const entry = num(r.entry), stop = num(r.stop);
  if (entry != null && stop != null) {
    const d = Math.abs(entry - stop);
    if (d > 0) return d;
  }
  return null;
}

/** Planned reward:reward multiple, from the plan alone. Pure. */
function plannedRFor(row) {
  const r = row || {};
  const risk = riskPointsFor(r);
  const entry = num(r.entry), target = num(r.target);
  if (risk == null || entry == null || target == null) return null;
  return Math.abs(target - entry) / risk;
}

/**
 * One row per trade, with its R. `points` is the realised move (signed).
 * A row with no risk figure is kept and marked unmeasured — dropping it would
 * silently shrink the count, which is the one number this module exists to keep.
 */
function buildLedger(rows, opts) {
  const o = opts || {};
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  const trades = [];

  for (const r of list) {
    const riskPoints = riskPointsFor(r);
    const points = num(r.points);
    const rMultiple = (riskPoints != null && riskPoints > 0 && points != null) ? points / riskPoints : null;
    trades.push({
      playbook: r.playbook != null ? r.playbook : null,
      day: r.day != null ? r.day : null,
      outcome: r.outcome != null ? r.outcome : null,
      contracts: num(r.contracts),
      entry: num(r.entry), stop: num(r.stop), target: num(r.target),
      riskPoints: riskPoints,
      points: points,
      rMultiple: rMultiple,
      plannedR: plannedRFor(r),
      measured: rMultiple != null,
      // machine = an autonomy machine order; app = a live order THIS app placed;
      // anoop = his own. Never inferred here — the caller states it.
      origin: (r.origin === 'app' || r.origin === 'anoop') ? r.origin : 'machine',
      netUsd: num(r.netUsd),
    });
  }

  const measured = trades.filter((t) => t.measured);
  const wins = measured.filter((t) => t.points > 0);
  const losses = measured.filter((t) => t.points < 0);
  const scratched = measured.filter((t) => t.points === 0);
  const sumR = measured.reduce((n, t) => n + t.rMultiple, 0);
  const grossWinR = wins.reduce((n, t) => n + t.rMultiple, 0);
  const grossLossR = Math.abs(losses.reduce((n, t) => n + t.rMultiple, 0));
  const planned = trades.map((t) => t.plannedR).filter((v) => v != null);
  const days = new Set(trades.map((t) => t.day).filter((d) => d != null));
  const byOrigin = { machine: 0, app: 0, anoop: 0 };
  for (const t of trades) byOrigin[t.origin] = (byOrigin[t.origin] || 0) + 1;
  const dayList = [...days].sort();

  return {
    trades: trades,
    totals: {
      count: trades.length,
      measured: measured.length,
      unmeasured: trades.length - measured.length,
      wins: wins.length,
      losses: losses.length,
      scratched: scratched.length,
      winRate: measured.length ? wins.length / measured.length : null,
      netR: measured.length ? sumR : null,
      avgR: measured.length ? sumR / measured.length : null,
      grossWinR: grossWinR,
      grossLossR: grossLossR,
      // Same shape as the repo's profit factor, in R rather than dollars.
      profitFactorR: grossLossR > 0 ? grossWinR / grossLossR : null,
      // What the plan ASKED for, averaged. Compared against avgR it shows
      // whether the plan's own geometry is being realised at all.
      avgPlannedR: planned.length ? planned.reduce((a, b) => a + b, 0) / planned.length : null,
      distinctDays: days.size,
      byOrigin: byOrigin,
      firstDay: dayList.length ? dayList[0] : null,
      lastDay: dayList.length ? dayList[dayList.length - 1] : null,
    },
  };
}

/** A compact human line. Pure. */
function describeTotals(t) {
  if (!t || !t.count) return 'no trades recorded yet';
  const r2 = (v) => (v == null ? '-' : (v >= 0 ? '+' : '') + v.toFixed(2) + 'R');
  const bits = [t.count + ' trade' + (t.count === 1 ? '' : 's')];
  if (t.measured && t.measured !== t.count) bits.push(t.measured + ' scored');
  if (t.measured) {
    bits.push(t.wins + 'W/' + t.losses + 'L' + (t.scratched ? '/' + t.scratched + 'S' : ''));
    bits.push('net ' + r2(t.netR));
    bits.push('avg ' + r2(t.avgR));
    if (t.avgPlannedR != null) bits.push('plan asked ' + t.avgPlannedR.toFixed(2) + 'R');
  }
  if (t.unmeasured) bits.push(t.unmeasured + ' unmeasured');
  // The breakdown is only shown when there is more than one origin, so the
  // common case stays a single short line — but a count that MIXES machine
  // orders, app-placed trades and his own is never presented as one number.
  if (t.byOrigin) {
    const parts = [];
    if (t.byOrigin.machine) parts.push('machine ' + t.byOrigin.machine);
    if (t.byOrigin.app) parts.push('app-placed ' + t.byOrigin.app);
    if (t.byOrigin.anoop) parts.push('yours ' + t.byOrigin.anoop);
    if (parts.length > 1) bits.push('(' + parts.join(' · ') + ')');
  }
  return bits.join(' · ');
}

module.exports = { buildLedger, describeTotals, riskPointsFor, plannedRFor, fromRoundTrip };