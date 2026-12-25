'use strict';
// 2026-11-20: the left panel's No-trade windows list. Refresh fetched a new calendar but the list never redrew,
// because it only came from the page-load state. news-days.js turns the server's news-status week into the list.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fromWeek, summary } = require('../renderer/design/ui_kits/payoutpartner/news-days.js');

const ts = (iso) => Date.parse(iso);
const week = [
  { date: '2026-11-16', isToday: false, isPast: true, holidays: [], events: [
    { title: 'CPI m/m', country: 'CAD', ts: ts('2026-11-16T13:30:00Z'), past: true },
    { title: 'Fed Chairman Warsh Speaks', country: 'USD', ts: ts('2026-11-16T17:00:00Z'), past: true },
  ] },
  { date: '2026-11-20', isToday: true, isPast: false, holidays: [{ title: 'Bank Holiday', country: 'GBP' }], events: [] },
  { date: '2026-11-21', isToday: false, isPast: false, holidays: [], events: [
    { title: 'Non-Farm Employment Change', country: 'USD', ts: ts('2026-11-21T13:30:00Z'), past: false },
  ] },
];

test('each day becomes one row group, with the weekday, the IST time and the currency', () => {
  const d = fromWeek(week);
  assert.deepEqual(d.map((x) => x.day), ['Mon 16/11', 'Fri 20/11', 'Sat 21/11']);
  assert.deepEqual(d[0].items[0], ['CPI m/m (CAD)', '19:00', 'high', true]);
  assert.deepEqual(d[0].items[1], ['Fed Chairman Warsh Speaks (USD)', '22:30', 'high', true]);
});

test('today is always present, marked, and keeps its holidays even with no events', () => {
  const t = fromWeek(week)[1];
  assert.deepEqual([t.today, t.past, t.items.length], [true, false, 0]);
  assert.deepEqual(t.holidays, ['Bank Holiday (GBP)']);
});

test('past days are marked past; later days are not', () => {
  const d = fromWeek(week);
  assert.deepEqual(d.map((x) => x.past), [true, false, false]);
});

test('nothing to show is an empty list, never a throw', () => {
  assert.deepEqual(fromWeek(null), []);
  assert.deepEqual(fromWeek([{ date: 'x' }]), []);
});

test('the refresh summary says what was found and when', () => {
  assert.equal(summary({ weekRedRemaining: 0, cacheAt: ts('2026-11-20T08:30:00Z'), cacheError: null }),
    'Calendar refreshed at 14:00 IST. No red-folder news left this week.');
  assert.equal(summary({ weekRedRemaining: 3, cacheAt: ts('2026-11-20T08:30:00Z'), cacheError: null }),
    'Calendar refreshed at 14:00 IST. 3 red-folder events left this week.');
  assert.match(summary({ weekRedRemaining: 0, cacheAt: 0, cacheError: 'ForexFactory fetch failed: timeout' }), /^Calendar not refreshed: ForexFactory fetch failed: timeout/);
});

test('the page loads the builder before live-ws.js, and the panel shows holidays and the last update', () => {
  const ui = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
  const html = fs.readFileSync(path.join(ui, 'Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('news-days.js') > 0 && html.indexOf('news-days.js') < html.indexOf('live-ws.js'));
  const ws = fs.readFileSync(path.join(ui, 'live-ws.js'), 'utf8');
  assert.match(ws, /window\.PP\.news = window\.PPNewsDays\.fromWeek\(m\.week\)/);
  const left = fs.readFileSync(path.join(ui, 'v2-left.jsx'), 'utf8');
  assert.match(left, /d\.holidays/);
  assert.match(left, /PP_NEWS_AT/);
});
