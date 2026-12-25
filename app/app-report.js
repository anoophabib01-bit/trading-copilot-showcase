'use strict';
// ── Desktop app reporting: "customer zero" (2026-11-06, admin bold round) ────
// The desktop app reports its own lifecycle onto the admin timeline: started,
// seen today, NinjaTrader bridge up/down, rule warnings by kind, day closed
// (date + plan grade), crashes. EVENTS ONLY: never trades, P&L, account ids,
// messages or anything typed. Off unless the config holds a ppa_ token the
// admin issued for this PC (Admin → Users → Link a desktop app), so it stays
// off for everyone else. Sending never blocks the app: events queue on disk
// and go out in the background; a refused token stops reporting until restart.

const fs = require('fs');
const path = require('path');
const atomicWrite = require('./atomic-write');

const DEFAULT_URL = 'https://fwmraeirutptwkibeurs.supabase.co/functions/v1/app-report';
const EVENTS = new Set(['app_started', 'app_seen', 'bridge_connected', 'bridge_lost', 'warning', 'crash', 'day_closed']);
const QUEUE_FILE = 'app-report-queue.json';
const MAX_QUEUE = 200, MAX_BATCH = 50, FLUSH_MS = 5 * 60 * 1000, SEEN_CHECK_MS = 60 * 60 * 1000;

// Screen alerts that are rule warnings to the trader, and the fixed kind each reports as.
const WARNING_KINDS = Object.freeze({
  'oversize-guard': 'oversize',
  'position-protection': 'trade_stop',
  'cycle-coach-guard': 'coach_guard',
  'mistake-pattern': 'mistake_pattern',
  'point-value-warning': 'point_value',
});

/** Keep only short, known fields. The server applies the same rule again. */
function sanitize(d) {
  const o = {}; d = d || {};
  if (typeof d.version === 'string' && /^[0-9A-Za-z.+_-]{1,20}$/.test(d.version)) o.version = d.version;
  if (typeof d.kind === 'string' && /^[a-z0-9_-]{1,40}$/.test(d.kind)) o.kind = d.kind;
  if (typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) o.date = d.date;
  if (d.plan === 'PASS' || d.plan === 'FAIL') o.plan = d.plan;
  if (typeof d.code === 'string' && /^[A-Za-z0-9_.:-]{1,40}$/.test(d.code)) o.code = d.code;
  return o;
}
const istDay = (ms) => new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 10);

function createReporter(o) {
  const file = path.join(o.dataDir, QUEUE_FILE);
  const log = o.log || ((m) => console.log('[app-report] ' + m));
  const fetchImpl = o.fetchImpl || ((...a) => fetch(...a));
  let refused = false, sending = false, seenDay = null, timers = [];
  let queue = [];
  try { const q = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(q)) queue = q.slice(-MAX_QUEUE); } catch (e) {}

  const token = () => { const t = String((o.getConfig() || {}).appReportToken || ''); return /^ppa_[0-9a-f]{64}$/.test(t) ? t : null; };
  const enabled = () => !refused && !!token();
  const save = () => { try { atomicWrite.writeAtomic(file, JSON.stringify(queue), 'utf8'); } catch (e) {} };

  function report(event, detail) {
    if (!enabled() || !EVENTS.has(event)) return false;
    queue.push({ event, at: new Date().toISOString(), detail: sanitize(detail) });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    save();
    return true;
  }
  function warning(obj) {
    const kind = obj && WARNING_KINDS[obj.type];
    return kind ? report('warning', { kind }) : false;
  }
  function seenToday(nowMs) {
    const d = istDay(nowMs != null ? nowMs : Date.now());
    if (d === seenDay) return false;
    if (report('app_seen')) { seenDay = d; return true; }
    return false;
  }
  async function flush() {
    if (sending || !queue.length || !enabled()) return;
    sending = true;
    const batch = queue.slice(0, MAX_BATCH);
    try {
      const cfg = o.getConfig() || {};
      const r = await fetchImpl(cfg.appReportUrl || DEFAULT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
        body: JSON.stringify({ version: o.version || '', events: batch }),
      });
      if (r.status === 401) { refused = true; queue = []; save(); log('the admin token was refused; reporting is off until the app restarts'); }
      else if (r.ok) { queue = queue.slice(batch.length); save(); }
      // anything else: keep the queue and try again next time
    } catch (e) { /* offline: keep the queue */ }
    finally { sending = false; }
  }
  function start() {
    if (!enabled()) return false;
    report('app_started', { version: o.version });
    seenToday();
    setTimeout(() => { flush(); }, 15 * 1000);
    timers.push(setInterval(() => { flush(); }, FLUSH_MS));
    timers.push(setInterval(() => { seenToday(); }, SEEN_CHECK_MS));
    timers.forEach((t) => t.unref && t.unref());
    log('reporting to the admin timeline (events only)');
    return true;
  }
  return { report, warning, seenToday, flush, start, enabled, pending: () => queue.length };
}

module.exports = { createReporter, sanitize, WARNING_KINDS, EVENTS, DEFAULT_URL };
