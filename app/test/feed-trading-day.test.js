// X25 (MASTER-PLAN, 2026-11-19): the live feed and the day record must agree on what "today" is.
// The G5 8-hour soak found the feed rolling at raw IST midnight while day_trades / gr_history roll at the
// day-rollup boundary (03:45 IST, the CME Globex break; or the forex broker's midnight). Between those times the
// feed counted a different day, and the desk reported "reconciliation FAILED" twice. A US session traded from
// India runs straight through IST midnight, so that window is a normal trading window, not an edge case.
const test = require('node:test');
const assert = require('node:assert');
const feed = require('../tv-broker-feed.js');
const dayRollup = require('../core/day-rollup.js');

const IST = 330 * 60000;
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - IST; // an IST wall-clock moment as epoch ms
const followNewYork = () => dayRollup.setDefaultRollover(null); // back to the futures rule after a forex test

// A state the fold has already carried two trades in, as of `atMs`.
function stateWithTwoTrades(atMs) {
  const st = feed.fold(feed.freshState(), { nowMs: atMs, balance: null, openSize: 0 });
  st.trades = [{ pnl: -36 }, { pnl: -2 }];
  st.tradeCount = 2;
  st.dayPnl = -38;
  return st;
}

// The firms' own day (2026-11-19, Anoop: "set it same as them"):
//  - Lucid (futures): positions closed by 4:45 PM ET, "Trading resumes at 6:00 PM", the daily loss limit holds
//    "until the next trading session" (support.lucidtrading.com: Allowed Trading Times; LucidPro Daily Loss Limit).
//    So the futures day starts at 18:00 New York time: 04:30 IST under EST, 03:30 IST under EDT.
//  - FundingPips (forex): "The daily loss limit resets at 00:00 Platform Time", UTC+2 winter / UTC+3 summer
//    (help.fundingpips.com: 2 Step Standard). That is the broker's midnight the MT5 hello gives the desk.
test('firm day: a futures day starts at 6:00 PM New York, 04:30 IST in US winter', () => {
  assert.equal(feed.tradingDayStartMs(ist(2026, 11, 19, 0, 10)), ist(2026, 11, 18, 4, 30), '00:10 belongs to the session that opened at 18:00 ET yesterday');
  assert.equal(feed.tradingDayStartMs(ist(2026, 11, 19, 4, 40)), ist(2026, 11, 19, 4, 30));
  assert.equal(dayRollup.tradingDayKey(ist(2026, 11, 19, 4, 20)), '2026-11-18', '04:20 IST is still inside Lucid\'s closed hour (16:45-18:00 ET)');
  assert.equal(dayRollup.tradingDayKey(ist(2026, 11, 19, 4, 30)), '2026-11-19');
});

test('firm day: a futures day starts at 6:00 PM New York, 03:30 IST in US summer', () => {
  assert.equal(dayRollup.tradingDayKey(ist(2026, 7, 15, 3, 20)), '2026-07-14');
  assert.equal(dayRollup.tradingDayKey(ist(2026, 7, 15, 3, 35)), '2026-07-15', 'the first trades of the new Lucid session (03:30 IST in summer) are the new day; 03:45 used to file them under yesterday');
  assert.equal(feed.tradingDayStartMs(ist(2026, 7, 15, 3, 40)), ist(2026, 7, 15, 3, 30));
});

test('X25: a session running through IST midnight stays one feed day', () => {
  const before = stateWithTwoTrades(ist(2026, 11, 18, 23, 50));
  const after = feed.fold(before, { nowMs: ist(2026, 11, 19, 0, 10), balance: null, openSize: 0 });
  assert.equal(after.tradeCount, 2, 'the trades taken before midnight are still today\'s');
  assert.equal(after.dayPnl, -38);
});

test('X25: the feed day does roll at the firm day start (04:30 IST in US winter)', () => {
  const before = stateWithTwoTrades(ist(2026, 11, 19, 4, 20));
  const after = feed.fold(before, { nowMs: ist(2026, 11, 19, 4, 40), balance: null, openSize: 0 });
  assert.equal(after.tradeCount, 0, 'a new trading day starts empty');
});

test('X25: a forex desk rolls at its broker\'s midnight', () => {
  try {
    dayRollup.setDefaultRollover(3 * 60 + 30); // FTMO server UTC+2 -> 03:30 IST in winter
    const night = stateWithTwoTrades(ist(2026, 11, 18, 23, 50));
    assert.equal(feed.fold(night, { nowMs: ist(2026, 11, 19, 0, 10), balance: null, openSize: 0 }).tradeCount, 2);
    const late = stateWithTwoTrades(ist(2026, 11, 19, 3, 20));
    assert.equal(feed.fold(late, { nowMs: ist(2026, 11, 19, 3, 40), balance: null, openSize: 0 }).tradeCount, 0);
  } finally { followNewYork(); }
});

test('X25: learning the forex rollover from the MT5 hello does not wipe the day', () => {
  // The desk starts on the futures rule (04:30 IST today) and switches once the add-on says the broker clock.
  try {
    const st = stateWithTwoTrades(ist(2026, 11, 19, 12, 0));
    dayRollup.setDefaultRollover(3 * 60 + 30);
    const after = feed.fold(st, { nowMs: ist(2026, 11, 19, 12, 1), balance: null, openSize: 0 });
    assert.equal(after.tradeCount, 2, 'same trading day, only the boundary moved');
    assert.equal(after.dayKeyMs, ist(2026, 11, 19, 3, 30), 'the carried state takes the new day start');
    assert.equal(feed.sameTradingDay(st.dayKeyMs, after.dayKeyMs), true);
  } finally { followNewYork(); }
});

test('X27: a day rollover keeps the account, so the next poll does not reset a second time', () => {
  const prev = Object.assign(feed.freshState(), { account: 'LFE0001', tradeCount: 3, trades: [{}, {}, {}] });
  const next = feed.startNewDay(prev);
  assert.equal(next.account, 'LFE0001');
  assert.equal(next.tradeCount, 0);
  assert.deepEqual(next.trades, []);
});

test('X25/X27 wiring: the poll rolls on the trading day and keeps the account', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const at = src.indexOf('const todayKeyMs = tvBrokerFeed.tradingDayStartMs(Date.now());');
  assert.ok(at > 0, 'the poll takes today from tradingDayStartMs');
  const roll = src.slice(at, at + 700);
  assert.match(roll, /!tvBrokerFeed\.sameTradingDay\(tvBrokerFeedState\.dayKeyMs, todayKeyMs\)/);
  assert.match(roll, /tvBrokerFeedState = tvBrokerFeed\.startNewDay\(tvBrokerFeedState\)/);
  assert.doesNotMatch(src, /tvBrokerFeed\.istDayStartMs\(Date\.now\(\)\)/, 'no poll path left on raw IST midnight');
});
