'use strict';
/* payout-clock.js - when do I get paid, and what moved it? (2026-11-01) */

// Every rule in this app exists to protect one date, and nothing on screen
// connected a click to it. This turns the trader's own record into that date,
// twice: as they have actually traded, and as "Rules-you", the same trades with
// the ones that broke a rule taken out. The gap is the learning curve, in days.
//
// HONEST BY CONSTRUCTION. A rate at or below zero never produces a date, and the
// range is one standard error wide, so a short noisy record reads as wide or
// open-ended. Rules-you is an estimate: removing a trade assumes the day would
// otherwise have gone the same way.

// PURE. No fs, no clock: the caller passes everything in.

const MIN_DAYS = 10;
const DEFAULT_FUNDED = { need: 5, minDay: 150 };

function rowId(r) { return [r.t, r.x, r.size, Math.round((Number(r.pnl) || 0) * 100)].join('|'); }

// Trades pooled across accounts, each counted once. A slot can hold copies of
// another slot's rows, and paper trades are not this trader's record.
function collectDays(stores) {
  const seen = new Set();
  const days = {};
  const byFlag = {};
  (stores || []).forEach((store) => {
    Object.keys(store || {}).forEach((iso) => {
      (store[iso] || []).forEach((r) => {
        if (/paper/i.test(String(r.__accountKey || r.__accountLabel || ''))) return;
        const id = rowId(r);
        if (seen.has(id)) return;
        seen.add(id);
        const pnl = Number(r.pnl) || 0;
        const flags = Array.isArray(r.flags) ? r.flags : [];
        const d = days[iso] = days[iso] || { iso, you: 0, rules: 0, n: 0, broken: 0 };
        d.you += pnl;
        d.n++;
        if (flags.length) d.broken++; else d.rules += pnl;
        flags.forEach((f) => {
          const b = byFlag[f] = byFlag[f] || { flag: f, trades: 0, pnl: 0 };
          b.trades++;
          b.pnl += pnl;
        });
      });
    });
  });
  return { days: Object.keys(days).sort().map((k) => days[k]), byFlag: Object.values(byFlag) };
}

function stats(values) {
  const n = values.length;
  if (!n) return { n: 0, mean: 0, se: 0 };
  const mean = values.reduce((a, v) => a + v, 0) / n;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) * (v - mean), 0) / n);
  return { n, mean, se: sd / Math.sqrt(n) };
}

// Days to cover an amount at a rate. Null means no date exists at that rate.
function daysAt(usd, rate) {
  if (usd <= 0) return 0;
  return rate > 0 ? Math.ceil(usd / rate) : null;
}

function estimate(remaining, s) {
  return {
    perDay: Math.round(s.mean * 100) / 100,
    days: daysAt(remaining, s.mean),
    best: daysAt(remaining, s.mean + s.se),
    worst: daysAt(remaining, s.mean - s.se),
  };
}

function fundedEstimate(need, values, minDay) {
  const rate = values.length ? values.filter((v) => v >= minDay).length / values.length : 0;
  const days = rate > 0 ? Math.ceil(need / rate) : (need <= 0 ? 0 : null);
  return { perDay: Math.round(rate * 100) / 100, days, best: days, worst: days };
}

function buildClock(input) {
  const i = input || {};
  const { days, byFlag } = collectDays(i.stores);
  const you = stats(days.map((d) => d.you));
  const rules = stats(days.map((d) => d.rules));
  const funded = String(i.stage).toUpperCase() === 'FUNDED';
  const f = Object.assign({}, DEFAULT_FUNDED, i.funded);
  const remaining = Math.max(0, Number(i.remaining) || 0);
  const need = Math.max(0, f.need - (Number(f.have) || 0));
  const costPerDay = Math.round((you.mean - rules.mean) * 100) / 100;
  return {
    stage: funded ? 'FUNDED' : 'EVAL',
    enough: days.length >= MIN_DAYS,
    tradingDays: days.length,
    minDays: MIN_DAYS,
    goal: funded ? need + ' qualifying days (' + f.minDay + '+)' : '$' + Math.round(remaining).toLocaleString('en-US') + ' to target',
    you: funded ? fundedEstimate(need, days.map((d) => d.you), f.minDay) : estimate(remaining, you),
    rules: funded ? fundedEstimate(need, days.map((d) => d.rules), f.minDay) : estimate(remaining, rules),
    costPerDay,
    dollarsPerDay: rules.mean > 0 ? Math.round(rules.mean * 100) / 100 : null,
    ledger: {
      youTotal: Math.round(days.reduce((a, d) => a + d.you, 0)),
      rulesTotal: Math.round(days.reduce((a, d) => a + d.rules, 0)),
      trades: days.reduce((a, d) => a + d.n, 0),
      broken: days.reduce((a, d) => a + d.broken, 0),
      byFlag: byFlag.map((b) => ({ flag: b.flag, trades: b.trades, pnl: Math.round(b.pnl) })).sort((a, b) => a.pnl - b.pnl),
      recent: days.slice(-10).reverse().map((d) => ({ iso: d.iso, you: Math.round(d.you), rules: Math.round(d.rules), broken: d.broken, n: d.n })),
    },
  };
}

// A dollar amount in days of Rules-you progress. Null when no such rate exists.
function daysFor(usd, dollarsPerDay) {
  if (!(dollarsPerDay > 0) || !Number.isFinite(Number(usd))) return null;
  return Math.round((Number(usd) / dollarsPerDay) * 10) / 10;
}

module.exports = { collectDays, buildClock, daysFor, daysAt, MIN_DAYS };
