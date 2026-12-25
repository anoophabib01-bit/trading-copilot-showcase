'use strict';
// ── Rulebook (2026-11-03) ───────────────────────────────────────────────────
// What the Rulebook screen and the Strip show: the firm's rules (locked, with
// live figures) and the trader's own rules for each style (editable, with
// today's counts). Pure: the server hands in the rows, styles, pack and risk.

const SW = require('./size-words'); // forex desk F1: size words come from the market profile
const { FIELDS, fieldMax } = require('./style-rules');

const IST_MS = 5.5 * 3600e3;
const minuteOfDayIST = (ms) => { const d = new Date(Number(ms) + IST_MS); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

function inWindow(min, w) {
  return w.endMin >= w.startMin ? (min >= w.startMin && min < w.endMin) : (min >= w.startMin || min < w.endMin);
}

function currentSession(windows, nowMs) {
  const m = minuteOfDayIST(nowMs);
  return (windows || []).find((w) => inWindow(m, w)) || null;
}

function firmRows(pack, risk, combined) {
  if (!pack) return [];
  const dd = pack.drawdown || {};
  const room = risk && risk.balance != null && risk.floor != null ? Math.round((risk.balance - risk.floor) * 100) / 100 : null;
  const start = Number(pack.startBalance);
  const toGo = risk && risk.balance != null && pack.profitTarget != null && Number.isFinite(start)
    ? Math.round((start + Number(pack.profitTarget) - risk.balance) * 100) / 100 : null;
  const rows = [
    { key: 'drawdown', label: 'Drawdown (' + (dd.type || 'type unknown') + ')', value: dd.amount != null ? Number(dd.amount) : null, unit: 'usd', live: room, liveLabel: 'room left today', locked: true },
    { key: 'profitTarget', label: 'Profit target', value: pack.profitTarget != null ? Number(pack.profitTarget) : null, unit: 'usd', live: toGo, liveLabel: 'to go', locked: true },
    { key: 'maxContracts', label: 'Max ' + SW.plural(), value: pack.maxContracts != null ? Number(pack.maxContracts) : null, unit: SW.plural(), live: combined.maxSize, liveLabel: 'biggest today', locked: true },
  ];
  if (pack.dailyLoss && pack.dailyLoss.limit != null) rows.push({ key: 'dailyLoss', label: 'Daily loss limit', value: Number(pack.dailyLoss.limit), unit: 'usd', live: combined.pnl < 0 ? -combined.pnl : 0, liveLabel: 'lost today', locked: true });
  if (pack.consistency && pack.consistency.pct != null) rows.push({ key: 'consistency', label: 'Consistency', value: Number(pack.consistency.pct), unit: 'pct', live: null, liveLabel: 'best day share', locked: true });
  return rows;
}

function buildRulebook(o) {
  const rows = Array.isArray(o.rows) ? o.rows : [];
  const session = currentSession(o.windows, o.nowMs);
  const out = { activeStyle: o.activeStyle || 'standard', session: session ? { name: session.name, startMin: session.startMin, endMin: session.endMin } : null, styles: {} };
  const combined = { trades: 0, pnl: 0, pnlUnknown: 0, maxSize: 0 };
  for (const style of Object.keys(o.styles || {})) {
    const mine = rows.filter((r) => (r.style || 'standard') === style);
    const known = mine.filter((r) => r.pnlUnknown !== true && Number.isFinite(Number(r.pnl)));
    const pnl = Math.round(known.reduce((a, r) => a + Number(r.pnl), 0) * 100) / 100;
    const sessionTrades = session ? mine.filter((r) => inWindow(minuteOfDayIST(r.entryAt || r.t || r.at), session)).length : 0;
    const today = { trades: mine.length, sessionTrades, pnl, pnlUnknown: mine.length - known.length };
    const pending = (o.pending || []).filter((p) => p.style === style);
    const fields = Object.keys(FIELDS).map((field) => {
      const p = pending.find((x) => x.field === field);
      // 2026-11-19: the ceiling can differ per market (forex holds run to the market close), and the page draws
      // its own range text and red-box check from these, so the max must be the market's, not the table's.
      return Object.assign({ field, value: o.styles[style][field], pending: p ? { value: p.value, effectiveDay: p.effectiveDay } : null },
        FIELDS[field], { max: fieldMax(field, o.market) });
    });
    out.styles[style] = { fields, today };
    combined.trades += today.trades;
    combined.pnl = Math.round((combined.pnl + pnl) * 100) / 100;
    combined.pnlUnknown += today.pnlUnknown;
  }
  combined.maxSize = rows.reduce((a, r) => Math.max(a, Number(r.size) || 0), 0);
  out.combined = combined;
  out.firm = firmRows(o.pack, o.risk, combined);
  out.firmKnown = !!o.pack;
  out.firmName = o.pack ? [o.pack.firm, o.pack.product].filter(Boolean).join(' · ') : null;
  // 2026-11-03 knowledge base: how the firm's rules work, with sources.
  out.firmFacts = Array.isArray(o.firmFacts) ? o.firmFacts : [];
  return out;
}

module.exports = { buildRulebook, currentSession, minuteOfDayIST, inWindow };
