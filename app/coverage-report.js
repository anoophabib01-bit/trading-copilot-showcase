'use strict';
/* ── coverage-report.js — is the recording actually GROWING? ─────────────────
 * (2026-09-22)
 *
 * WHY THIS EXISTS. Anoop, 2026-09-22: "I want daily coverage line so the growth
 * is visible." The archive is the only market-data asset this app owns that
 * TradingView cannot re-serve — its whole purpose is to accumulate history that
 * is permanently unavailable the moment it is missed. That makes "is it still
 * growing?" a question that has to be ANSWERED every day, not assumed. A
 * recorder that has quietly stopped looks exactly like a market that went
 * quiet, which is the failure this project has already paid for twice (three
 * weeks of rejected pulls on 2026-09-22, and the 2026-09-01 missed evening).
 *
 * ── WHY USABLE DAYS, NOT BAR COUNTS ────────────────────────────────────────
 * "1,283 bars across 10 files" reads like a healthy dataset and is really three
 * real sessions plus seven fragments. A study needs DAYS it can treat as
 * sessions, so a day counts only at >= 60% of a full one. The raw bar total is
 * still carried, as context — never as the score.
 *
 * ── WHY THE TARGET IS 60 DAYS ──────────────────────────────────────────────
 * The binding constraint on any playbook study is the number of INDEPENDENT
 * setups, not calendar time, and setups need sessions to occur in. 60 usable
 * days is roughly 90-150 setups for a lower-timeframe playbook firing a few
 * times a session, which is the scale at which this project's own numbers
 * started meaning something. It is a research floor, not a promise.
 *
 * PURE. No fs, no clock, no chart — the caller supplies per-day bar counts.
 * Unit-tested in test/coverage-report.test.js.
 */

// Bars in a full ~23-hour CME session, by timeframe. The yardstick a captured
// day is measured against. Mirrors scripts/archive-health.js, which now
// requires this file so the two can never disagree about what "a day" means.
const FULL_SESSION_BARS = Object.freeze({ '1': 1380, '5': 276, '15': 92, '30': 46, '60': 23 });

// A day below this fraction of a full session is minutes, not a session, and
// must never be counted as a trading day a study can use.
const USABLE_SESSION = 0.6;

const DEFAULT_TARGET_DAYS = 60;

// Trading days per week, for turning a count into a calendar estimate.
const TRADING_DAYS_PER_WEEK = 5;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function median(list) {
  if (!list.length) return null;
  const s = list.slice().sort(function (a, b) { return a - b; });
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function pct(part, whole) {
  if (!whole) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/**
 * Summarise one timeframe's recorded days.
 *
 * @param {string} tf
 * @param {Array<{day:string, bars:number}>} days
 * @param {{targetDays?:number}} [opts]
 */
function summariseTf(tf, days, opts) {
  const o = opts || {};
  const full = FULL_SESSION_BARS[String(tf)] || null;
  const targetDays = num(o.targetDays) || DEFAULT_TARGET_DAYS;

  const rows = (Array.isArray(days) ? days : [])
    .map(function (d) {
      const bars = num(d && d.bars) || 0;
      const day = String((d && d.day) || '');
      return { day: day, bars: bars, pct: full ? pct(bars, full) : null };
    })
    .filter(function (d) { return d.day; })
    .sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });

  const usable = rows.filter(function (d) { return d.pct != null && d.pct >= USABLE_SESSION * 100; });
  const partial = rows.filter(function (d) { return d.pct != null && d.pct < USABLE_SESSION * 100; });
  const bars = rows.reduce(function (a, d) { return a + d.bars; }, 0);
  const medBars = median(rows.map(function (d) { return d.bars; }));
  const daysToTarget = Math.max(0, targetDays - usable.length);

  return {
    tf: String(tf),
    fullSessionBars: full,
    dayFiles: rows.length,
    usableDays: usable.length,
    partialDays: partial.length,
    totalBars: bars,
    medianBars: medBars,
    medianPct: (full && medBars != null) ? pct(medBars, full) : null,
    firstDay: rows.length ? rows[0].day : null,
    lastDay: rows.length ? rows[rows.length - 1].day : null,
    targetDays: targetDays,
    daysToTarget: daysToTarget,
    weeksToTarget: Math.ceil(daysToTarget / TRADING_DAYS_PER_WEEK),
    pctOfTarget: pct(usable.length, targetDays),
    ready: daysToTarget === 0,
  };
}

/** Index a previous report by timeframe, for the growth delta. */
function previousByTf(previous) {
  const out = {};
  const tfs = (previous && previous.timeframes) || [];
  for (const t of tfs) out[String(t.tf)] = t;
  return out;
}

/**
 * Build the whole report.
 *
 * @param {Object<string, Array<{day:string,bars:number}>>} perTf
 * @param {{at?:string, previous?:object, targetDays?:number}} [opts]
 *   `previous` is the last stored report; when present each timeframe gains
 *   `daysGained` / `barsGained`, which is what makes this a GROWTH line
 *   rather than a snapshot he has to remember the last number of.
 */
function build(perTf, opts) {
  const o = opts || {};
  const prev = previousByTf(o.previous);
  const tfs = Object.keys(perTf || {}).sort();
  const timeframes = tfs.map(function (tf) {
    const s = summariseTf(tf, perTf[tf], { targetDays: o.targetDays });
    const p = prev[tf] || null;
    s.daysGained = p ? s.usableDays - (num(p.usableDays) || 0) : null;
    s.barsGained = p ? s.totalBars - (num(p.totalBars) || 0) : null;
    return s;
  });
  return { at: o.at || null, timeframes: timeframes };
}

/** Signed delta as a string, or empty when there is nothing to compare against. */
function delta(n) {
  if (n == null) return '';
  if (n === 0) return ' (±0)';
  return ' (' + (n > 0 ? '+' : '') + n + ')';
}

/**
 * THE ONE LINE. This is the line Anoop asked for: read it and you know whether
 * the recording grew since yesterday, and how far the nearest finish line is.
 */
function headline(report, focusTf) {
  const at = (report && report.at) ? String(report.at).slice(0, 10) : '';
  const tfs = (report && report.timeframes) || [];
  if (!tfs.length) return '📈 BAR COVERAGE ' + at + ' — nothing recorded yet.';

  const focus = tfs.filter(function (t) { return t.tf === String(focusTf); })[0] || tfs[0];
  const rest = tfs.filter(function (t) { return t.tf !== focus.tf; });

  let out = '📈 BAR COVERAGE ' + at + ' — ' + focus.tf + 'm '
    + focus.usableDays + '/' + focus.targetDays + ' usable days'
    + ' (' + (focus.pctOfTarget == null ? '?' : focus.pctOfTarget + '%') + ')'
    + delta(focus.daysGained);

  if (focus.ready) out += ' · READY to study';
  else out += ' · ~' + focus.weeksToTarget + ' weeks to go';

  if (rest.length) {
    out += ' · ' + rest.map(function (t) {
      return t.tf + 'm ' + t.usableDays + '/' + t.targetDays + delta(t.daysGained);
    }).join(' · ');
  }
  return out;
}

/** The folded detail: per-timeframe evidence behind the headline. */
function body(report) {
  const tfs = (report && report.timeframes) || [];
  const L = [];
  for (const t of tfs) {
    L.push(t.tf + 'm: ' + t.usableDays + ' usable of ' + t.dayFiles + ' day-files'
      + (t.partialDays ? ' (' + t.partialDays + ' partial — discarded)' : '')
      + ' · ' + t.totalBars + ' bars' + delta(t.barsGained)
      + ' · median ' + t.medianBars + '/' + t.fullSessionBars + ' bars per day'
      + (t.medianPct == null ? '' : ' (' + t.medianPct + '% of a session)'));
    L.push('    ' + t.firstDay + ' -> ' + t.lastDay
      + (t.daysToTarget ? ' · ' + t.daysToTarget + ' more usable days to reach ' + t.targetDays : ' · target reached'));
  }
  L.push('');
  L.push('A day counts only at ' + (USABLE_SESSION * 100) + '% or more of a ~23h CME session.'); // futures-history
  L.push('Recording only grows while the app is running and connected — a missed stretch cannot be re-fetched.');
  return L.join('\n');
}

module.exports = {
  FULL_SESSION_BARS, USABLE_SESSION, DEFAULT_TARGET_DAYS, TRADING_DAYS_PER_WEEK,
  summariseTf, build, headline, body, previousByTf, median, pct,
};
