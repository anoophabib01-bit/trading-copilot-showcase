// node --test test/desk-time.test.js
// Stage 1 (2026-11-29): times the server writes into text can be shown in the trader's own zone, named.
// With no zone (the owner's app, or a desk whose zone is not known) everything reads as India time, as before.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const dt = require('../desk-time');
const na = require('../no-ai-answers');
const { buildSituationCard } = require('../situation-card');

const WINTER = Date.UTC(2026, 10, 27, 14, 30, 0); // 27 Nov 2026 14:30 UTC = 20:00 IST = 09:30 New York = 14:30 London
const SUMMER = Date.UTC(2026, 6, 1, 13, 30, 0);   // 1 Jul 2026 13:30 UTC = 19:00 IST = 09:30 New York (EDT) = 14:30 London (BST)

test('no zone, or a zone that is not real, falls back to India time and says it is only the fallback', () => {
  for (const tz of [null, undefined, '', '  ', 'Mars/Olympus', 42, {}]) assert.deepEqual(dt.zoneOf(tz), { tz: 'Asia/Kolkata', label: 'IST', known: false });
  assert.deepEqual(dt.zoneOf('Asia/Kolkata'), { tz: 'Asia/Kolkata', label: 'IST', known: true });
});

test('a real zone is named by its city', () => {
  assert.deepEqual(dt.zoneOf('America/New_York'), { tz: 'America/New_York', label: 'New York time', known: true });
  assert.equal(dt.zoneOf('Europe/London').label, 'London time');
  assert.equal(dt.zoneOf('UTC').label, 'UTC');
  assert.equal(dt.zoneOf('Australia/Sydney').label, 'Sydney time');
});

test('the fallback is exactly the old arithmetic (ms + 5.5 h)', () => {
  for (const ms of [WINTER, SUMMER, 0, 1764245999999]) {
    const old = new Date(ms + 5.5 * 3600e3).toISOString();
    assert.equal(dt.hhmm(ms, dt.zoneOf(null)), old.slice(11, 16));
    assert.equal(dt.dayKey(ms, dt.zoneOf(null)), old.slice(0, 10));
  }
});

test('clock and calendar in the trader\'s zone, daylight saving included', () => {
  const ny = dt.zoneOf('America/New_York'), ldn = dt.zoneOf('Europe/London'), syd = dt.zoneOf('Australia/Sydney');
  assert.equal(dt.hhmm(WINTER, ny), '09:30');
  assert.equal(dt.hhmm(SUMMER, ny), '09:30');
  assert.equal(dt.hhmm(WINTER, ldn), '14:30');
  assert.equal(dt.hhmm(SUMMER, ldn), '14:30');
  assert.equal(dt.offsetMin(ny, WINTER), -300);
  assert.equal(dt.offsetMin(ny, SUMMER), -240);
  assert.equal(dt.dayKey(WINTER, syd), '2026-11-28', 'already tomorrow in Sydney');
});

test('a session window kept in IST minutes is shown on the trader\'s clock', () => {
  const ny = dt.zoneOf('America/New_York');
  assert.equal(dt.minText(dt.fromIstMin(1200, ny, WINTER)), '09:30'); // 20:00 IST
  assert.equal(dt.minText(dt.fromIstMin(60, ny, WINTER)), '14:30', 'an IST time after midnight is the day before in New York');
  assert.equal(dt.fromIstMin(1200, dt.zoneOf(null), WINTER), 1200, 'unchanged with no zone');
});

// ── where the text is built ──────────────────────────────────────────────────
const news = { week: [{ date: '2026-11-27', isToday: true, isPast: false, events: [{ title: 'CPI', country: 'USD', ts: WINTER, past: false }], holidays: [] }] };
const base = {
  rulebook: { cloud: true, activeStyle: 'standard', session: { name: 'NY', startMin: 1200, endMin: 1320 },
    styles: { standard: { today: { trades: 0, sessionTrades: 0, pnl: 0 }, fields: [] } } },
  windows: [{ name: 'London', startMin: 810, endMin: 900 }, { name: 'NY', startMin: 1200, endMin: 1320 }],
  news, nextNews: { title: 'CPI', time: '20:00', ts: WINTER }, nowMs: WINTER,
};

test('no-AI answers, no zone: India time, word for word as before', () => {
  assert.equal(na.answer('any news coming?', base), 'Red-folder news, IST:\nToday: CPI (USD) 20:00');
  assert.equal(na.answer('trading windows', base), 'London 13:30–15:00 IST · NY 20:00–22:00 IST\nNY is open now.');
  assert.match(na.answer('Can I trade now?', base), /\nNews: CPI at 20:00 IST\n/);
  assert.equal(na.answer('any news coming?', { nextNews: base.nextNews }), 'Next news: CPI at 20:00 IST.');
});

test('no-AI answers, the trader\'s zone: the same facts on their clock, with the zone named', () => {
  const c = Object.assign({}, base, { tz: 'America/New_York' });
  assert.equal(na.answer('any news coming?', c), 'Red-folder news, New York time:\nToday: CPI (USD) 09:30');
  assert.equal(na.answer('trading windows', c), 'London 03:00–04:30 New York time · NY 09:30–11:30 New York time\nNY is open now.');
  assert.match(na.answer('Can I trade now?', c), /\nNews: CPI at 09:30 New York time\n/);
  assert.equal(na.answer('any news coming?', { nextNews: base.nextNews, tz: 'America/New_York', nowMs: WINTER }), 'Next news: CPI at 09:30 New York time.');
});

test('no-AI news: an event is filed under the trader\'s own calendar day', () => {
  const lateIst = Date.UTC(2026, 10, 27, 19, 30, 0); // 28 Nov 01:00 IST, still 27 Nov 14:30 in New York
  const wk = { week: [{ date: '2026-11-28', isToday: false, isPast: false, events: [{ title: 'NFP', ts: lateIst, past: false }], holidays: [] }] };
  assert.equal(na.answer('any news coming?', { news: wk }), 'Red-folder news, IST:\n28/11: NFP 01:00');
  assert.equal(na.answer('any news coming?', { news: wk, tz: 'America/New_York', nowMs: WINTER }), 'Red-folder news, New York time:\nToday: NFP 14:30');
});

test('the assistant\'s live facts: India time with no zone, the trader\'s clock with one', () => {
  const o = { nowMs: WINTER, rulebook: base.rulebook, windows: base.windows, nextNews: { title: 'CPI', atMs: WINTER + 30 * 60000 }, rows: [{ t: WINTER - 20 * 60000, x: WINTER - 10 * 60000, side: 'LONG', size: 1, pnl: 50 }] };
  const ist = buildSituationCard(o), ny = buildSituationCard(Object.assign({ tz: 'America/New_York' }, o));
  assert.match(ist, /Now: 2026-11-27 Fri 20:00 IST\. NY window is open \(20:00–22:00 IST\)\./);
  assert.match(ist, /Next news: CPI at 20:30 IST, in 30 min\./);
  assert.match(ist, /Last trade 19:40–19:50 IST,/);
  assert.match(ny, /Now: 2026-11-27 Fri 09:30 New York time\. NY window is open \(09:30–11:30 New York time\)\./);
  assert.match(ny, /Next news: CPI at 10:00 New York time, in 30 min\./);
  assert.match(ny, /Last trade 09:10–09:20 New York time,/);
  assert.doesNotMatch(ny, /IST/);
});

// ── the state the screen reads (pp-state.js) ─────────────────────────────────
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState } = require('../pp-state');
const cfg = { acctSlots: [{ id: 'a', name: 'Eval A', size: '50K', stage: 'EVAL' }], activeSlotId: 'a', mode: 'eval' };
const dataDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp-zone-'));

test('the zone to show times in rides on the state: India time unless the desk knows the trader\'s', () => {
  const dir = dataDir();
  assert.deepEqual(buildPpState(dir, cfg, { rules: {}, mode: 'eval' }).zone, { tz: 'Asia/Kolkata', label: 'IST', known: false });
  assert.deepEqual(buildPpState(dir, cfg, { rules: {}, mode: 'eval', cloud: true, timeZone: 'America/New_York' }).zone, { tz: 'America/New_York', label: 'New York time', known: true });
  assert.equal(buildPpState(dir, cfg, { rules: {}, mode: 'eval', cloud: true, timeZone: 'nonsense' }).zone.known, false);
});

test('the next news item carries its own moment; its IST fields are unchanged', () => {
  const ts = Math.floor(Date.now() / 1000) * 1000 + 2 * 3600e3;
  const st = buildPpState(dataDir(), cfg, { rules: {}, mode: 'eval', redFolder: [{ title: 'CPI', country: 'USD', date: new Date(ts).toISOString() }] });
  assert.equal(st.nextNews.ts, ts);
  assert.equal(st.nextNews.time, new Date(ts + 5.5 * 3600e3).toISOString().slice(11, 16));
  assert.equal(st.nextNews.title, 'CPI');
});

test('server.js: the zone reaches the no-AI answers, the live facts and the screen state; the owner\'s app gets none', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /function deskTimeZone\(\) \{\r?\n  if \(!CLOUD_DESK\) return null;/);
  assert.match(src, /deskTime\.validZone\(plan\.time_zone\) \|\| deskTime\.validZone\(\(loadConfig\(\) \|\| \{\}\)\.traderTimezone\)/);
  assert.equal((src.match(/tz: deskTimeZone\(\)/g) || []).length, 2, 'noAiContext and situationCardNow');
  assert.match(src, /timeZone: deskTimeZone\(\)/);
});

test('the live facts with no window open name the next one on the trader\'s clock; which one is next is still judged in IST', () => {
  const o = { nowMs: WINTER - 8 * 3600e3, rulebook: Object.assign({}, base.rulebook, { session: null }), windows: base.windows }; // 12:00 IST
  assert.match(buildSituationCard(o), /No window open\. Next: London 13:30–15:00 IST\./);
  assert.match(buildSituationCard(Object.assign({ tz: 'America/New_York' }, o)), /No window open\. Next: London 03:00–04:30 New York time\./);
});
