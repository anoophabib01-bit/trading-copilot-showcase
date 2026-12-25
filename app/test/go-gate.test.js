'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../core/go-gate');

const NOW = Date.UTC(2026, 10, 2, 15, 0);
const WINDOWS = [{ name: 'London', startMin: 810, endMin: 900 }, { name: 'NY', startMin: 1200, endMin: 1320 }];
const clear = () => ({
  now: NOW, istMinutes: 1230, windows: WINDOWS, tvConnected: true, checklistDone: true, guards: [{ name: 'Size guard', state: 'armed' }],
  today: { pnl: 0, n: 0 }, dayStop: 400, maxTrades: 12, mech: { ok: true, aligned: true, receivedAt: NOW - 1000 },
  news: { known: true, inBlackout: false },
});
const run = (over) => G.evaluate(Object.assign(clear(), over));

test('everything clear is GO', () => { assert.strictEqual(run({}).level, 'go'); });

test('NY after the US clock change runs 20:00-22:00 IST, from the rules', () => {
  assert.strictEqual(G.inSession(WINDOWS, 19 * 60 + 30), false);
  assert.strictEqual(G.inSession(WINDOWS, 21 * 60 + 30), true);
});

test('a window that crosses midnight still works', () => {
  const w = [{ startMin: 1380, endMin: 60 }];
  assert.strictEqual(G.inSession(w, 1400), true);
  assert.strictEqual(G.inSession(w, 30), true);
  assert.strictEqual(G.inSession(w, 120), false);
});

test('the day cut comes after the last session', () => {
  assert.strictEqual(G.dayCutMinute(WINDOWS), 1320);
  assert.strictEqual(G.dayCutMinute([]), 1320);
});

test('the day stop is the hard tier, tightened by the funded cap', () => {
  const r = { dailyLossTiers: { hard: -400 }, dailyLossCap: 200 };
  assert.strictEqual(G.effectiveDayStop(r, 300, 'EVAL'), 400);
  assert.strictEqual(G.effectiveDayStop(r, 300, 'FUNDED'), 200);
  assert.strictEqual(G.effectiveDayStop({}, 300, 'EVAL'), 300);
});

test('a calendar with only past events is unknown, not clear', () => {
  const h = G.newsHealth([{ date: '2026-10-30T08:30:00-04:00' }], NOW - 1000, NOW);
  assert.strictEqual(h.known, false);
  assert.match(h.reason, /out of date/);
});

test('an empty or old calendar is unknown', () => {
  assert.strictEqual(G.newsHealth([], NOW, NOW).known, false);
  assert.strictEqual(G.newsHealth([{ date: '2026-11-06T08:30:00-05:00' }], NOW - 7 * 3600e3, NOW).known, false);
});

test('a current calendar is known', () => {
  assert.strictEqual(G.newsHealth([{ date: '2026-11-06T08:30:00-05:00' }], NOW - 1000, NOW).known, true);
});

test('an out-of-date calendar blocks GO', () => {
  const r = run({ news: { known: false, reason: 'News calendar is out of date' } });
  assert.strictEqual(r.level, 'pending');
  assert.ok(r.reasons.includes('News calendar is out of date'));
});

// 2026-11-20 Anoop: news is shown, never judged; taking or skipping a trade around it is the trader's choice.
test('a news window never makes the badge NO-GO', () => { const r = run({ news: { known: true, inBlackout: true } }); assert.ok(!r.reasons.some((x) => /news/i.test(x))); });

test('each hard stop is NO-GO and named', () => {
  const cases = [
    [{ breached: true }, /breached/], [{ belowFloor: true }, /below the floor/], [{ tvConnected: false }, /TradingView/],
    [{ today: { pnl: -400, n: 1 } }, /Day stop/], [{ today: { pnl: 0, n: 12 } }, /Trade limit/], [{ checklistDone: false }, /Checklist/],
    [{ guards: [{ name: 'Protection', state: 'failed' }] }, /Protection not protecting/], [{ guards: [{ name: 'Protection', state: 'blind' }] }, /blind/],
    [{ mech: null }, /No chart read/], [{ mech: { ok: false, status: 'TV offline' } }, /TV offline/],
    [{ mech: { ok: true, receivedAt: NOW - 300000 } }, /stale/],
  ];
  for (const [over, re] of cases) {
    const r = run(over);
    assert.strictEqual(r.level, 'nogo');
    assert.ok(r.reasons.some((x) => re.test(x)), String(re));
  }
});

test('alarm-only guards hold the day at pending', () => {
  const r = run({ guards: [{ name: 'Size guard', state: 'alarm' }] });
  assert.strictEqual(r.level, 'pending');
  assert.ok(r.reasons.some((x) => /cannot act/.test(x)));
});

test('guard modes map the same way V3 shows them', () => {
  const want = { armed: 'armed', 'alarm-only': 'alarm', off: 'off', blind: 'blind', 'blind-pnl': 'blind', stale: 'blind', failed: 'failed', 'close-failed': 'failed', 'not-running': 'failed', 'fired-still-open': 'failed', 'brand-new': 'failed' };
  for (const k of Object.keys(want)) assert.strictEqual(G.guardStateOf(k), want[k], k);
});

test('the panel names the next US event, not whatever is first', () => {
  const ev = [{ title: 'Cash Rate', country: 'AUD', date: '2026-11-03T03:30:00Z' }, { title: 'Non-Farm Employment Change', country: 'USD', date: '2026-11-06T13:30:00Z' }];
  assert.strictEqual(G.nextRelevantNews(ev, NOW).title, 'Non-Farm Employment Change');
});

test('with no US event left, any event still shows', () => {
  assert.strictEqual(G.nextRelevantNews([{ title: 'Cash Rate', country: 'AUD', date: '2026-11-03T03:30:00Z' }], NOW).title, 'Cash Rate');
  assert.strictEqual(G.nextRelevantNews([], NOW), null);
});

