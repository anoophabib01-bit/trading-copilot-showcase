'use strict';
/* go-gate.js - the one GO / NO-GO decision (2026-11-01) */

// The 2026-11-01 audit found the decision living in the browser, with its own
// hardcoded session windows that went an hour wrong the day US clocks changed.
// The server now decides from rules.json and V3 only displays the answer.
//
// Same split as before: GO needs every input known and clear, and anything
// unknown can never resolve to GO.

// PURE. No fs, no clock: the caller passes the time in.

function guardStateOf(mode) {
  if (mode === 'off') return 'off';
  if (mode === 'alarm-only') return 'alarm';
  if (mode === 'armed') return 'armed';
  if (mode === 'stale' || /^blind/.test(String(mode))) return 'blind';
  return 'failed';
}

function inSession(windows, istMinutes) {
  return (windows || []).some((w) => {
    if (w.endMin > w.startMin) return istMinutes >= w.startMin && istMinutes < w.endMin;
    return istMinutes >= w.startMin || istMinutes < w.endMin;
  });
}

// The day closes after the last session, not during it. A window that crosses
// IST midnight is ignored: the cut must stay inside one calendar day.
function dayCutMinute(windows) {
  const ends = (windows || []).filter((w) => w.endMin > w.startMin).map((w) => w.endMin);
  return ends.length ? Math.max.apply(null, ends) : 22 * 60;
}

// The hard tier is the self-stop. Funded also has a daily cap, and the lower wins.
function effectiveDayStop(rules, fallback, stage) {
  const r = rules || {};
  const hard = Math.abs(Number(r.dailyLossTiers && r.dailyLossTiers.hard));
  let stop = Number.isFinite(hard) && hard > 0 ? hard : fallback;
  const cap = Number(r.dailyLossCap);
  if (String(stage).toUpperCase() === 'FUNDED' && Number.isFinite(cap) && cap > 0) stop = Math.min(stop, cap);
  return stop;
}

// A calendar with nothing left in it is either a quiet week or last week's data.
// ForexFactory always has events to the end of its week, so an empty remainder
// means the copy is stale. It must read as unknown, never as clear.
function newsHealth(events, fetchedAt, now) {
  const times = (events || []).map((e) => new Date(e.date).getTime()).filter(Number.isFinite);
  if (!times.length) return { known: false, reason: 'News calendar not loaded' };
  if (Math.max.apply(null, times) < now) return { known: false, reason: 'News calendar is out of date' };
  if (!fetchedAt || now - fetchedAt > 6 * 3600e3) return { known: false, reason: 'News calendar has not refreshed for over 6 hours' };
  return { known: true, reason: null };
}

// The next event a US index trader needs to see. Every red-folder event still
// opens a blackout; this only decides which one the panel names. Without it an
// AUD rate decision hid Non-Farm Payrolls.
function nextRelevantNews(events, now) {
  const up = (events || []).map((e) => ({ title: e.title, country: e.country, ts: new Date(e.date).getTime() }))
    .filter((e) => e.ts > now).sort((a, b) => a.ts - b.ts);
  return up.filter((e) => e.country === 'USD')[0] || up[0] || null;
}

function names(list) { return list.map((g) => g.name).join(', '); }

function evaluate(input) {
  const i = input || {};
  const hard = [];
  const soft = [];
  const guards = i.guards || [];
  const today = i.today || { pnl: 0, n: 0 };
  const byState = (s) => guards.filter((g) => g.state === s);

  if (i.breached) hard.push('Account breached');
  if (i.belowFloor) hard.push('Balance is below the floor');
  if (!i.tvConnected) hard.push((i.feedName || 'TradingView') + ' disconnected');
  if (i.dayStop != null && today.pnl <= -i.dayStop) hard.push('Day stop hit');
  if (i.maxTrades && today.n >= i.maxTrades) hard.push('Trade limit reached (' + today.n + '/' + i.maxTrades + ')');
  if (i.requireChecklist !== false && !i.checklistDone) hard.push('Checklist not done today');
  if (byState('blind').length) hard.push(names(byState('blind')) + ' blind');
  if (byState('failed').length) hard.push(names(byState('failed')) + ' not protecting');
  // 2026-11-20 Anoop: news is shown, never judged. Taking or skipping a trade around news is the trader's choice.
  // So a red-folder window no longer makes the GO badge NO-GO; the news list shows it.

  const m = i.mech;
  const fresh = m && m.ok && i.now - m.receivedAt <= 240000;
  if (!m) hard.push('No chart read yet');
  else if (!m.ok) hard.push('Chart read failing' + (m.status ? ' (' + m.status + ')' : ''));
  else if (!fresh) hard.push('Chart read is stale');

  if (i.windowRule !== false && !inSession(i.windows, i.istMinutes)) soft.push('Outside session window'); // off on a fresh desk
  if (i.news && i.news.known === false) soft.push(i.news.reason);
  if (i.breakActive) soft.push('Break timer active');
  if (byState('off').length) soft.push(names(byState('off')) + ' off');
  if (byState('alarm').length) soft.push(names(byState('alarm')) + ' warn only, cannot act');
  if (fresh && !m.aligned) soft.push('4H / 1H not aligned');

  if (hard.length) return { level: 'nogo', reasons: hard };
  if (soft.length) return { level: 'pending', reasons: soft };
  return { level: 'go', reasons: ['In session, aligned, no active blocks'] };
}

module.exports = { guardStateOf, inSession, dayCutMinute, effectiveDayStop, newsHealth, nextRelevantNews, evaluate };
