// node --test test/market-hours.test.js
// Step 5 of the post-soak plan (2026-11-20): at 04:32 IST the desk said "the chart feed has probably stalled"
// when the market had simply been on its daily break and had reopened two minutes earlier. market-hours.js has
// the story. All instants below are UTC; New York is UTC-5 in November and UTC-4 in July.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { closedReason, openMinutesBetween } = require('../market-hours');
const { buildStatus } = require('../htf-status');

const ms = (iso) => Date.parse(iso);
const htf = { ok: true, bias: 'bearish', structure15m: 'bearish', structure1h: 'bullish', confirmation: 'disagrees', bars15mUsed: 40 };
const watchers = [{ label: '1H', running: true }, { label: '15M', running: true }];
const status = (lastIso, nowIso, extra) => buildStatus(Object.assign({ htf, watchers, lastBarMs: ms(lastIso), nowMs: ms(nowIso), tvConnected: true, feedName: 'NinjaTrader' }, extra || {}));

test('LAST NIGHT, replayed: an old bar two minutes after the daily break is the market, not the feed', () => {
  // Newest 15M bar 03:15 IST = 21:45Z = 16:45 ET Thursday; warning at 04:32 IST = 23:02Z = 18:02 ET.
  const st = status('2026-11-19T21:45:00Z', '2026-11-19T23:02:00Z');
  assert.equal(st.stale, true, 'the read is still old — that has not changed');
  assert.ok(st.marketPause, 'and now it says why');
  assert.equal(st.marketPause.kind, 'daily-break');
  assert.equal(st.marketPause.closedNow, false, 'it had reopened at 18:00 ET');
  assert.equal(st.marketPause.openMinutes, 17, '15 minutes before the break + 2 after it');
  assert.match(st.evidence, /MARKET JUST REOPENED after its daily break; no new 15M bar has closed yet\./);
  assert.match(st.evidence, /The feed is fine/);
  assert.match(st.evidence, /do not trust this side yet/, 'still warns against trusting an old read');
  assert.doesNotMatch(st.evidence, /probably stalled/, 'the false alarm is gone');
  assert.match(st.headline, /^HTF PAUSED — market just reopened, last side BEARISH$/);
});

test('a REAL stall during open hours still says the feed has probably stalled', () => {
  // Tuesday 14:00 -> 15:00 ET: an hour of open market with no new bar.
  const st = status('2026-11-17T19:00:00Z', '2026-11-17T20:00:00Z');
  assert.equal(st.marketPause, null);
  assert.match(st.evidence, /STALE READ, do not trust this side\..*so the chart feed has probably stalled\./);
  assert.match(st.headline, /^HTF STALE/);
});

test('a stall that STARTED before the break and ran long after it is still a stall', () => {
  // 16:45 ET -> 19:00 ET: 15 open minutes before the break, 60 after. 75 > 35, so the feed really is behind.
  const st = status('2026-11-19T21:45:00Z', '2026-11-20T00:00:00Z');
  assert.equal(st.marketPause, null);
  assert.match(st.evidence, /probably stalled/);
});

test('over the weekend the desk says the market is closed', () => {
  // Friday 16:50 ET -> Saturday 10:00 ET.
  const st = status('2026-11-20T21:50:00Z', '2026-11-21T15:00:00Z');
  assert.equal(st.marketPause.kind, 'weekend');
  assert.equal(st.marketPause.closedNow, true);
  assert.match(st.evidence, /MARKET CLOSED for its weekend close; no new bars until it reopens\./);
  assert.match(st.headline, /^HTF PAUSED — market closed/);
});

test('Sunday evening, just after the futures reopen', () => {
  // Friday 16:50 ET -> Sunday 18:10 ET: 10 open minutes before, 10 after.
  const st = status('2026-11-20T21:50:00Z', '2026-11-22T23:10:00Z');
  assert.equal(st.marketPause.kind, 'weekend');
  assert.equal(st.marketPause.closedNow, false);
  assert.match(st.evidence, /MARKET JUST REOPENED after its weekend close/);
});

test('forex keeps its own hours: open an hour earlier on Sunday, and no daily break is claimed', () => {
  const sun1720 = ms('2026-11-22T22:20:00Z'); // Sunday 17:20 ET
  assert.equal(closedReason(sun1720, 'forex'), null, 'forex has reopened');
  assert.equal(closedReason(sun1720, 'futures'), 'weekend', 'futures has not');
  // The same Thursday gap that is a daily break on futures is NOT excused on forex.
  const fx = status('2026-11-19T21:45:00Z', '2026-11-19T23:02:00Z', { market: 'forex' });
  assert.equal(fx.marketPause, null);
  assert.match(fx.evidence, /probably stalled/, 'without a known break, warning is the safe side');
});

test('daylight saving is handled by the clock, not a table', () => {
  // July: New York is UTC-4, so the daily break is 21:00-22:00Z instead of 22:00-23:00Z.
  assert.equal(closedReason(ms('2026-07-16T21:30:00Z'), 'futures'), 'daily-break', '17:30 EDT');
  assert.equal(closedReason(ms('2026-11-19T21:30:00Z'), 'futures'), null, '16:30 EST, still open');
  const st = status('2026-07-16T20:45:00Z', '2026-07-16T22:02:00Z'); // 16:45 -> 18:02 EDT
  assert.equal(st.marketPause.kind, 'daily-break');
  assert.equal(st.marketPause.openMinutes, 17);
});

test('a gap that CROSSES the clock change still counts right (the slower per-step path)', () => {
  // US clocks went back on Sunday 1 November 2026. Friday 16:50 EDT (20:50Z) -> Sunday 18:10 EST (23:10Z):
  // 10 open minutes before the weekend, 10 after the reopen. The offset differs at the two ends, so the scan
  // cannot use one offset and must look each step up.
  const g = openMinutesBetween(ms('2026-10-30T20:50:00Z'), ms('2026-11-01T23:10:00Z'), 'futures');
  assert.deepEqual(g, { openMinutes: 20, crossed: 'weekend' });
});

test('the fast path and the slow path agree wherever both can run', () => {
  // The arithmetic clock must give the same answer as the Intl one, or the speed-up has changed behaviour.
  const a = ms('2026-11-16T00:00:00Z'), b = ms('2026-11-20T23:00:00Z');
  for (let t = a; t < b; t += 37 * 60000) {
    assert.equal(closedReason(t, 'futures', -5 * 3600000), closedReason(t, 'futures'), new Date(t).toISOString());
  }
});

test('the break is Monday to Thursday only — Friday 17:00 is the weekend', () => {
  assert.equal(closedReason(ms('2026-11-17T22:30:00Z'), 'futures'), 'daily-break', 'Tuesday 17:30 ET');
  assert.equal(closedReason(ms('2026-11-20T22:30:00Z'), 'futures'), 'weekend', 'Friday 17:30 ET');
  assert.equal(closedReason(ms('2026-11-17T23:00:00Z'), 'futures'), null, 'Tuesday 18:00 ET has reopened');
});

test('a real disconnect still says FEED DOWN, whatever the hour', () => {
  const st = status('2026-11-21T14:00:00Z', '2026-11-21T15:00:00Z', { tvConnected: false });
  assert.match(st.evidence, /FEED DOWN/);
});

test('a fresh read is untouched', () => {
  const st = status('2026-11-17T19:45:00Z', '2026-11-17T20:00:00Z');
  assert.equal(st.stale, false);
  assert.equal(st.marketPause, null);
});

test('open minutes are counted in five-minute steps and capped, so a bad timestamp cannot spin', () => {
  assert.deepEqual(openMinutesBetween(ms('2026-11-17T20:00:00Z'), ms('2026-11-17T19:00:00Z'), 'futures'), { openMinutes: 0, crossed: null });
  const t0 = Date.now();
  openMinutesBetween(0, ms('2026-11-17T20:00:00Z'), 'futures'); // 56 years apart
  assert.ok(Date.now() - t0 < 2000, 'bounded by the five-day cap');
});

test('the server tells the status builder which market it is', () => {
  const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = SERVER.indexOf('htfStatus.buildStatus({');
  assert.match(SERVER.slice(at, at + 1200), /market: marketProfile\.profile\(\)\.market,/);
});
