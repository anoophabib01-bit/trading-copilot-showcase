// node --test test/soak-lib.test.js
// G5 soak kit (cloud/desk/test/soak-lib.mjs): hold the day's trading until the desk has a flat baseline, and count
// the once-a-minute event-loop stall line apart from errors.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const lib = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'cloud', 'desk', 'test', 'soak-lib.mjs')).href);

test('the preamble is the leading hello / connection / account lines, nothing after the first trade event', async () => {
  const { preambleLength } = await lib();
  const nt = [[1, 'hello', {}], [2, 'account', {}], [2, 'account', {}], [3, 'account', {}], [63, 'order', {}], [63.2, 'account', {}]];
  assert.equal(preambleLength(nt), 4);
  assert.equal(preambleLength([[1, 'hello', {}], [3, 'connection', {}], [4, 'account', {}], [9, 'execution', {}]]), 3);
  assert.equal(preambleLength([[1, 'order', {}]]), 0);
  assert.equal(preambleLength([]), 0);
});

test('after go the clock reads the preamble\'s last second, then runs at the replay speed', async () => {
  const { resumeT0 } = await lib();
  const now = 1_000_000, speed = 29;
  const T0 = resumeT0(now, 3, speed);
  assert.ok(Math.abs(((now - T0) / 1000) * speed - 3) < 1e-6);
  assert.ok(Math.abs(((now + 2069 - T0) / 1000) * speed - 63) < 0.01); // the first order 60 session-seconds later = 2.07 s
});

test('baseline: a flat balance with no trade yet; anything else waits', async () => {
  const { baselineReady } = await lib();
  assert.equal(baselineReady({ balanceAtLastFlat: 24936, wasFlat: true, tradeCount: 0 }), true);
  assert.equal(baselineReady(null), false);
  assert.equal(baselineReady({ balanceAtLastFlat: null, wasFlat: true, tradeCount: 0 }), false);
  assert.equal(baselineReady({ wasFlat: true, tradeCount: 0 }), false);
  assert.equal(baselineReady({ balanceAtLastFlat: 24936, wasFlat: false, tradeCount: 0 }), false);
  assert.equal(baselineReady({ balanceAtLastFlat: 24936, wasFlat: true, tradeCount: 1 }), false); // the first trade already went past
});

test('desk lines: the [slow] stall line is a stall, not an error; real errors and reconciliation still count', async () => {
  const { deskLineCounts } = await lib();
  const log = [
    '[desk] started',
    '[desk!] [slow] server stalled for 646ms in the last minute',
    '[desk!] [slow] server stalled for 1662ms in the last minute',
    '[desk!] [panel-repair] orders re-render did not take: "no result"',
    '[desk!] [day-record] reconciliation FAILED: the three P&L stores disagree by $0.36',
    '[desk!] uncaughtException: boom',
    '[bridge!] not a desk line',
  ].join('\n');
  assert.deepEqual(deskLineCounts(log), { crash: 1, errors: 3, stalls: 2, worstStallMs: 1662, reconFailed: 1 });
  assert.deepEqual(deskLineCounts(''), { crash: 0, errors: 0, stalls: 0, worstStallMs: 0, reconFailed: 0 });
});

test('trade spans and the fastest speed the desk can still tell trades apart at', async () => {
  const { tradeSpans, maxResolvableSpeed, DESK_CADENCE } = await lib();
  const day = [[1, 'hello', {}], [63, 'position', { instrument: 'MNQ 12-26', quantity: -1 }], [213, 'position', { instrument: 'MNQ 12-26', quantity: -2 }],
    [249, 'position', { instrument: 'MNQ 12-26', quantity: 0 }], [310, 'position', { instrument: 'MNQ 12-26', quantity: 1 }],
    [320, 'position', { instrument: 'MGC 12-26', quantity: 1 }], [363, 'position', { instrument: 'MNQ 12-26', quantity: 0 }],
    [380, 'position', { instrument: 'MGC 12-26', quantity: 0 }], [500, 'position', { instrument: 'MNQ 12-26', quantity: 1 }]];
  assert.deepEqual(tradeSpans(day), [{ open: 63, close: 249 }, { open: 310, close: 380 }, { open: 500, close: null }]); // flat only when every instrument is
  // flat gaps 61 and 120 s, opens 186 and 70 s: min(61 / 15, 120 / 15, 186 / 6, 70 / 6)
  assert.equal(maxResolvableSpeed(day, DESK_CADENCE), 61 / 15);
  assert.equal(maxResolvableSpeed([[1, 'hello', {}]]), Infinity);
});

test('the soak compares the futures trade count only where the desk can resolve it', async () => {
  const fs = require('node:fs');
  const soak = fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'desk', 'test', 'soak.mjs'), 'utf8');
  assert.match(soak, /cadence: true \}/);
  assert.match(soak, /d\.countable = d\.speed <= d\.maxSpeed;/);
  assert.match(soak, /const off = \(s\) => \(d\.countable && s\.deskTrades !== s\.harnessTrades\) \|\| /);
});

test('the replay and the soak use the hold', async () => {
  const fs = require('node:fs');
  const dir = path.join(__dirname, '..', '..', 'cloud', 'desk', 'test');
  const soak = fs.readFileSync(path.join(dir, 'soak.mjs'), 'utf8');
  const replay = fs.readFileSync(path.join(dir, 'replay-connector.mjs'), 'utf8');
  assert.match(soak, /'--hold'\], repo, \{\}, 'db'\);/);
  assert.match(soak, /\/soak\/go', \{ method: 'POST' \}/);
  assert.match(soak, /if \(!d\.baselineBeforeGo\) r\('no flat baseline before the trading started'\);/);
  assert.match(replay, /if \(p === '\/soak\/go' && req\.method === 'POST'\) return send\(\{ released: go\(\) \}\);/);
});

// X26 (MASTER-PLAN, 2026-11-19): the desk's feed holds TODAY; the harness holds every day it has folded. The G5
// 8-hour soak compared the two whole, so once the run crossed a trading-day rollover they legitimately differed for
// the rest of the run (forex desk 0 trades against harness 17). Compare like with like: the harness trades of the
// desk's own trading day. Both name a day the same way: the desk's day start is on its own IST date, and the
// harness labels the session that opens 18:00 ET (04:30 IST in winter) with that same date.
test('X26: the harness is compared on the desk\'s own trading day only', async () => {
  const { harnessTradesForDeskDay } = await lib();
  const IST = 330 * 60000;
  const dayStart = Date.UTC(2026, 10, 19, 4, 30) - IST; // 04:30 IST 2026-11-19 = 18:00 EST on the 18th
  const harness = [{ day: '2026-11-18', pnl: -36 }, { day: '2026-11-18', pnl: -2 }, { day: '2026-11-19', pnl: 62 }];
  assert.deepEqual(harnessTradesForDeskDay(harness, dayStart).map((t) => t.pnl), [62]);
  assert.equal(harnessTradesForDeskDay(harness, null).length, 3, 'before the desk has folded a day, compare everything');
});
