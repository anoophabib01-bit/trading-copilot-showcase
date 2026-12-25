'use strict';
// ── Key levels from bars (2026-11-02) ───────────────────────────────────────
// Calculates what the chart's Pine indicators draw, so levels stop depending on
// TradingView. Pure: bars in, levels out. A level without enough history is null,
// because a missing level is safer than a wrong one.
//
// The trading day starts at 18:00 ET and belongs to the next date, so Sunday
// evening opens Monday's session and with it the new week.

const { getSwingLevels } = require('./detectors.js');

const SESSION_START_HOUR_ET = Number(require('./market-profile').profile().dayEndsET.split(':')[0]); // F1: 18, read from the market profile
const DAY_MS = 86400000;

// Measured from the zones ICT Everything drew on a 15m chart on 2026-11-02. On a 240m
// chart the same zones snap to 4-hour bars, so compare on 15m or lower only. The second
// block's end is inferred from one day: anything from 23:00 to 00:30 ET fits.
const SESSIONS = [
  { name: '18:00-20:00 ET', hours: [18, 19] },
  { name: '20:00-00:00 ET', hours: [20, 21, 22, 23] },
];

const etParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric',
});

function etOf(unixSeconds) {
  const parts = {};
  for (const p of etParts.formatToParts(new Date(unixSeconds * 1000))) parts[p.type] = Number(p.value);
  return parts;
}

function tradeDate(unixSeconds) {
  const parts = etOf(unixSeconds);
  const base = Date.UTC(parts.year, parts.month - 1, parts.day);
  const day = parts.hour >= SESSION_START_HOUR_ET ? base + DAY_MS : base;
  return new Date(day).toISOString().slice(0, 10);
}

function mondayOf(date) {
  const ms = Date.parse(date + 'T00:00:00Z');
  const daysSinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return new Date(ms - daysSinceMonday * DAY_MS).toISOString().slice(0, 10);
}

// Runs of bars sharing a key, in time order.
function groupBy(bars, keyOf) {
  const groups = [];
  for (const b of bars) {
    const key = keyOf(b);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.bars.push(b);
    else groups.push({ key, bars: [b] });
  }
  return groups;
}

const highOf = (g) => (g ? Math.max(...g.bars.map((b) => b.high)) : null);
const lowOf = (g) => (g ? Math.min(...g.bars.map((b) => b.low)) : null);

// A gap stays open until a later bar trades all the way through it.
function openFvgs(bars, limit = 5) {
  const open = [];
  for (let i = (bars || []).length - 1; i >= 2 && open.length < limit; i--) {
    const a = bars[i - 2];
    const c = bars[i];
    const gap = a.high < c.low ? { direction: 'BULLISH', gapLow: a.high, gapHigh: c.low, time: c.time }
      : a.low > c.high ? { direction: 'BEARISH', gapLow: c.high, gapHigh: a.low, time: c.time } : null;
    if (!gap) continue;
    const later = bars.slice(i + 1);
    const filled = gap.direction === 'BULLISH'
      ? later.some((b) => b.low <= gap.gapLow)
      : later.some((b) => b.high >= gap.gapHigh);
    if (!filled) open.push(gap);
  }
  return open;
}

function sessionRanges(bars) {
  if (!bars.length) return [];
  const latest = tradeDate(bars[bars.length - 1].time);
  const today = bars.filter((b) => tradeDate(b.time) === latest);
  return SESSIONS.map(({ name, hours }) => {
    const inside = today.filter((b) => hours.includes(etOf(b.time).hour));
    if (!inside.length) return null;
    return { name, high: Math.max(...inside.map((b) => b.high)), low: Math.min(...inside.map((b) => b.low)) };
  }).filter(Boolean);
}

function computeKeyLevels({ h1 = [], m15 = [], m5 = [] }) {
  const days = groupBy(h1, (b) => tradeDate(b.time));
  const weeks = groupBy(h1, (b) => mondayOf(tradeDate(b.time)));
  const months = groupBy(h1, (b) => tradeDate(b.time).slice(0, 7));
  const last = (list, back = 1) => list[list.length - back] || null;
  // The oldest group may start partway through, so it can never be a prior period.
  const prior = (list) => (list.length >= 3 ? list[list.length - 2] : null);
  const swings = getSwingLevels(h1);
  return {
    weekOpen: last(weeks) ? last(weeks).bars[0].open : null,
    monthOpen: last(months) ? last(months).bars[0].open : null,
    pdh: highOf(prior(days)),
    pdl: lowOf(prior(days)),
    pwh: highOf(prior(weeks)),
    pwl: lowOf(prior(weeks)),
    todayHigh: highOf(last(days)),
    todayLow: lowOf(last(days)),
    swingHighs: swings.swingHighs,
    swingLows: swings.swingLows,
    fvgs: openFvgs(m15),
    sessions: sessionRanges(m5),
  };
}

function levelsText(l) {
  const named = [['W.O.', l.weekOpen], ['M.O.', l.monthOpen], ['PDH', l.pdh], ['PDL', l.pdl], ['PWH', l.pwh], ['PWL', l.pwl], ['Today high', l.todayHigh], ['Today low', l.todayLow]];
  const lines = named.filter(([, v]) => v !== null).map(([k, v]) => k + ' ' + v);
  for (const v of l.swingHighs) lines.push('Swing high ' + v);
  for (const v of l.swingLows) lines.push('Swing low ' + v);
  const parts = [];
  if (lines.length) parts.push('Lines: ' + lines.join(', '));
  const zones = [...(l.sessions || []).map((z) => `${z.name} ${z.low}-${z.high}`), ...l.fvgs.map((f) => `${f.direction} FVG ${f.gapLow}-${f.gapHigh}`)];
  if (zones.length) parts.push('Zones: ' + zones.join(', '));
  return parts.length ? parts.join(' | ') : 'no key levels drawn';
}

module.exports = { tradeDate, openFvgs, computeKeyLevels, levelsText };
