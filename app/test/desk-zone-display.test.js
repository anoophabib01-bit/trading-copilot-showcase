// node --test test/desk-zone-display.test.js
// Stage 2 (2026-11-29): on a cloud desk that knows the trader's zone, every time the trader SEES is on their clock
// and named ("New York time"). With no zone (the owner's app, or a desk whose zone is not known) the text is exactly
// what it was: India time and "IST". Display only; rule clocks, trading days and storage keys are not touched.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dt = require('../desk-time');
const fx = require('../po3-forex-secondary');
const chart = require('../no-ai-chart');
const { buildPpState } = require('../pp-state');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const zt = require(path.join(KIT, 'zone-time.js'));
const { fromWeek, summary } = require(path.join(KIT, 'news-days.js'));

const WINTER = Date.UTC(2026, 10, 27, 14, 30, 0); // 20:00 IST = 09:30 New York (EST)
const SUMMER = Date.UTC(2026, 6, 1, 13, 30, 0);   // 19:00 IST = 09:30 New York (EDT)
const NY = { tz: 'America/New_York', label: 'New York time', known: true };
const IST_FALLBACK = { tz: 'Asia/Kolkata', label: 'IST', known: false };
const oldIso = (ms) => new Date(ms + 5.5 * 3600e3).toISOString();

// ── server side: desk-time.clockOf ──────────────────────────────────────────
test('clockOf: no zone is the owner\'s old en-IN line and "IST", character for character', () => {
  for (const tz of [null, undefined, '', 'Mars/Olympus']) {
    for (const ms of [WINTER, SUMMER, Date.UTC(2026, 0, 1, 18, 31, 7)]) {
      assert.deepEqual(dt.clockOf(ms, tz), { time: new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }), label: 'IST' });
    }
  }
});

test('clockOf: a cloud desk in New York reads New York time, daylight saving included', () => {
  assert.deepEqual(dt.clockOf(WINTER, 'America/New_York'), { time: '09:30:00', label: 'New York time' });
  assert.deepEqual(dt.clockOf(SUMMER, 'America/New_York'), { time: '09:30:00', label: 'New York time' });
  assert.deepEqual(dt.clockOf(WINTER, 'Europe/London'), { time: '14:30:00', label: 'London time' });
});

test('the forex Power of 3 line names the zone it was given, and IST when none (owner text unchanged)', () => {
  assert.equal(fx.message('EURUSD', null, 'ACCUMULATION', '14:05:00', null, ''), 'POWER OF 3 [EURUSD — secondary watch] — ACCUMULATION at 14:05:00 IST | 1H bias: unknown');
  assert.equal(fx.message('EURUSD', null, 'ACCUMULATION', '09:30:00', null, '', 'New York time'), 'POWER OF 3 [EURUSD — secondary watch] — ACCUMULATION at 09:30:00 New York time | 1H bias: unknown');
});

test('no-AI "last trades": IST with no zone (as before), the trader\'s clock and name with one', () => {
  const rows = [{ t: WINTER, side: 'long', size: 1, pnl: 50 }];
  assert.equal(chart.lastTrades(rows, 1), 'Last 1 trade (IST):\n• ' + oldIso(WINTER).slice(5, 16).replace('T', ' ') + ' LONG 1 · +$50.00');
  assert.equal(chart.lastTrades(rows, 1, 'America/New_York'), 'Last 1 trade (New York time):\n• 11-27 09:30 LONG 1 · +$50.00');
});

// ── server side: the page state (pp-state.js) ───────────────────────────────
function dataDir(trades) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-zone-'));
  fs.mkdirSync(path.join(dir, 'accounts', 'a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'accounts', 'a', 'day_trades.json'), JSON.stringify(trades));
  return dir;
}
const cfg = { acctSlots: [{ id: 'a', name: 'Eval A', size: '50K', stage: 'EVAL' }], activeSlotId: 'a', mode: 'eval' };
const trades = { '2026-11-27': [{ t: WINTER, x: WINTER + 60000, xp: 21000, side: 'long', size: 1, pnl: 20 }] };

test('page state: trade and last-exit times on the trader\'s clock on a cloud desk', () => {
  const st = buildPpState(dataDir(trades), cfg, { rules: {}, mode: 'eval', cloud: true, timeZone: 'America/New_York' });
  assert.deepEqual(st.zone, NY);
  assert.equal(st.journalTrades[0].time, '09:30');
  assert.equal(st.lastExit.time, '09:31');
});

test('page state: with no zone the owner\'s times are the old IST arithmetic', () => {
  const st = buildPpState(dataDir(trades), cfg, { rules: {}, mode: 'eval' });
  assert.deepEqual(st.zone, IST_FALLBACK);
  assert.equal(st.journalTrades[0].time, oldIso(WINTER).slice(11, 16));
  assert.equal(st.lastExit.time, oldIso(WINTER + 60000).slice(11, 16));
});

test('page state: red-folder news is filed by the trader\'s calendar day on a cloud desk', () => {
  // 02:00 UTC on the 27th = 07:30 IST on the 27th = 21:00 New York on the 26th.
  const late = '2026-11-27T02:00:00Z';
  const redFolder = [{ title: 'GDP', country: 'USD', date: late }];
  const ny = buildPpState(dataDir(trades), cfg, { rules: {}, mode: 'eval', cloud: true, timeZone: 'America/New_York', redFolder });
  const nyRow = ny.news.find((d) => d.items.length);
  assert.equal(nyRow.iso, '2026-11-26');
  assert.deepEqual(nyRow.items[0], ['GDP (USD)', '21:00', 'high']);
  const own = buildPpState(dataDir(trades), cfg, { rules: {}, mode: 'eval', redFolder });
  const ownRow = own.news.find((d) => d.items.length);
  assert.equal(ownRow.iso, '2026-11-27');
  assert.deepEqual(ownRow.items[0], ['GDP (USD)', '07:30', 'high']);
});

// ── the page: zone-time.js and news-days.js ─────────────────────────────────
test('zone-time: no zone, or a zone that is only the IST fallback, is exactly ms + 5.5 h and "IST"', () => {
  for (const z of [null, undefined, IST_FALLBACK, { tz: 'America/New_York', label: 'New York time', known: false }, { tz: 'Mars/Olympus', label: 'x', known: true }]) {
    for (const ms of [WINTER, SUMMER, 0]) {
      assert.equal(zt.hhmm(ms, z), oldIso(ms).slice(11, 16));
      assert.equal(zt.hhmmss(ms, z), oldIso(ms).slice(11, 19));
      assert.equal(zt.day(ms, z), oldIso(ms).slice(0, 10));
    }
    assert.equal(zt.label(z), 'IST');
    assert.equal(zt.known(z), false);
    assert.equal(zt.fromIstMin(1140, z, WINTER), 1140);
  }
});

test('zone-time: a cloud desk in New York, winter and summer', () => {
  assert.equal(zt.hhmm(WINTER, NY), '09:30');
  assert.equal(zt.hhmm(SUMMER, NY), '09:30');
  assert.equal(zt.hhmmss(WINTER, NY), '09:30:00');
  assert.equal(zt.label(NY), 'New York time');
  assert.equal(zt.minText(zt.fromIstMin(1200, NY, WINTER)), '09:30', '20:00 IST in winter');
  assert.equal(zt.minText(zt.fromIstMin(1140, NY, SUMMER)), '09:30', '19:00 IST in summer');
  assert.equal(zt.day(Date.UTC(2026, 10, 27, 2, 0), NY), '2026-11-26');
});

test('news list: re-filed by the trader\'s day and timed on their clock; holidays stay on their date', () => {
  const week = [
    { date: '2026-11-26', isToday: false, isPast: true, holidays: [{ title: 'Thanksgiving', country: 'USD' }], events: [] },
    { date: '2026-11-27', isToday: true, isPast: false, holidays: [], events: [
      { title: 'GDP', country: 'USD', ts: Date.parse('2026-11-27T02:00:00Z'), past: true },  // 21:00 New York on the 26th
      { title: 'CPI', country: 'USD', ts: WINTER, past: false },                            // 09:30 New York on the 27th
    ] },
  ];
  const d = fromWeek(week, NY, WINTER);
  assert.deepEqual(d.map((x) => [x.iso, x.today, x.past]), [['2026-11-26', false, true], ['2026-11-27', true, false]]);
  assert.deepEqual(d[0].items, [['GDP (USD)', '21:00', 'high', true]]);
  assert.deepEqual(d[0].holidays, ['Thanksgiving (USD)']);
  assert.deepEqual(d[1].items, [['CPI (USD)', '09:30', 'high', false]]);
  // the owner's list is unchanged: IST days, IST times
  const own = fromWeek(week, IST_FALLBACK);
  assert.deepEqual(own.map((x) => x.iso), ['2026-11-26', '2026-11-27']);
  assert.deepEqual(own[1].items[0], ['GDP (USD)', '07:30', 'high', true]);
  assert.deepEqual(fromWeek(week, IST_FALLBACK), fromWeek(week));
});

test('news refresh line: the trader\'s clock and name on a cloud desk, IST otherwise', () => {
  assert.match(summary({ cacheAt: WINTER, weekRedRemaining: 0 }, NY), /^Calendar refreshed at 09:30 New York time\. /);
  assert.match(summary({ cacheAt: WINTER, weekRedRemaining: 0 }), /^Calendar refreshed at 20:00 IST\. /);
});

test('the page loads zone-time.js before the scripts that use it, and the cloud state reaches PP.zone', () => {
  const html = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
  const at = html.indexOf('src="zone-time.js"');
  assert.ok(at > 0 && at < html.indexOf('news-days.js') && at < html.indexOf('live-ws.js') && at < html.indexOf('v2-left.jsx'));
  assert.match(fs.readFileSync(path.join(KIT, 'Workspace v3.html'), 'utf8'), /src="zone-time\.js"/);
  assert.match(fs.readFileSync(path.join(KIT, 'live-data.js'), 'utf8'), /PP\.zone = s\.zone/);
  const left = fs.readFileSync(path.join(KIT, 'v2-left.jsx'), 'utf8');
  assert.doesNotMatch(left, /IST from ForexFactory · times in IST/);
  assert.match(left, /from ForexFactory · times in \{PPZoneTime\.label\(\)\}/);
});

test('server alerts write their time through the shown zone, never a hard-coded " IST"', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.doesNotMatch(src, /FVG on \$\{cfg\.label\} at \$\{istTime\} IST/);
  assert.doesNotMatch(src, /candle \$\{barCloseIST\} IST/);
  assert.doesNotMatch(src, /marked on chart at \$\{istTime\} IST/);
  assert.doesNotMatch(src, /' at ' \+ istTime \+ ' IST/);
  assert.match(src, /function shownClock\(ms\) \{ return deskTime\.clockOf\(ms, deskTimeZone\(\)\); \}/);
  // deskTimeZone() is null off a cloud desk, which is what keeps the owner's text unchanged
  assert.match(src, /function deskTimeZone\(\) \{\n  if \(!CLOUD_DESK\) return null;/);
});
