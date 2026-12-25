'use strict';
// X30 (MASTER-PLAN), the reconciliation half. Live 2026-11-19, a new futures desk started against NinjaTrader
// with a trade already made that day: the backfill rebuilt that trade from the order history into `trades`
// (and SELF-HEAL wrote it into day_trades), but never into the fold's balance-delta dayPnl. So the check read
// "feed 0, day_trades sum -55.18, gr_history -55.18" and a customer saw "Self-repair: daily-reconcile" in the
// Session Thread, again after every later trade that day, because each one changed the signature. Nothing had
// been repaired either: the check only reports.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dailyReconciliationCheck, reconcileNotice } = require('../feed-protocol.js');

const PRE = -55.18; // the trade closed before the desk's first poll (19 Nov)

test('a desk woken mid-session: the pre-feed trade alone is not a mismatch', () => {
  const obs = { dayPnl: 0, dayTradesSum: PRE, grHistoryPnl: PRE, tradeCount: 1, tradesLength: 1 };
  assert.equal(dailyReconciliationCheck(obs).verdict, 'fail', 'without preFeedPnl it is the 19 Nov false alarm');
  const r = dailyReconciliationCheck({ ...obs, preFeedPnl: PRE });
  assert.equal(r.verdict, 'pass');
  assert.equal(r.evidence.explainedByPreFeed, true, 'flagged so the server logs it once instead of alerting');
});

test('every later trade that day still agrees (no per-trade repeat after a wake)', () => {
  // The fold scores each live trade into dayPnl AND it lands in day_trades; the pre-feed gap stays constant.
  let feed = 0, rows = PRE;
  for (const pnl of [120.5, -40.25, 63, -18.4]) {
    feed = Math.round((feed + pnl) * 100) / 100;
    rows = Math.round((rows + pnl) * 100) / 100;
    const r = dailyReconciliationCheck({ dayPnl: feed, dayTradesSum: rows, grHistoryPnl: rows, preFeedPnl: PRE, tradeCount: 2, tradesLength: 2 });
    assert.equal(r.verdict, 'pass', 'trade ' + pnl + ' must not re-announce');
  }
});

test('a real disagreement after a wake still fails', () => {
  // A trade the fold never saw beyond the pre-feed one: the feed is short by $30 more than the backfill explains.
  const r = dailyReconciliationCheck({ dayPnl: 100, dayTradesSum: PRE + 100 - 30, grHistoryPnl: PRE + 100 - 30, preFeedPnl: PRE });
  assert.equal(r.verdict, 'fail');
  assert.match(r.impact, /disagree by \$30\.00/);
  assert.equal(r.evidence.explainedByPreFeed, undefined);
});

test('no pre-feed trades: behaviour is unchanged', () => {
  assert.equal(dailyReconciliationCheck({ dayPnl: 50, dayTradesSum: 50, grHistoryPnl: 50 }).verdict, 'pass');
  assert.equal(dailyReconciliationCheck({ dayPnl: 50, dayTradesSum: 20, grHistoryPnl: 20 }).verdict, 'fail');
  assert.equal(dailyReconciliationCheck({ dayPnl: 50, dayTradesSum: 50, grHistoryPnl: 50 }).evidence.explainedByPreFeed, undefined);
});

test('the trader-facing notice is honest: a check, not a self-repair, with the gap', () => {
  const r = dailyReconciliationCheck({ dayPnl: 100, dayTradesSum: 70, grHistoryPnl: 70 });
  const text = reconcileNotice(r);
  assert.doesNotMatch(text, /self-repair|repaired|fixed/i);
  assert.match(text, /\$30\.00/);
  assert.match(text, /Nothing was changed/);
  assert.match(reconcileNotice({ key: 'daily-count', evidence: {} }), /trade count/);
});

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');

test('server: backfilled trades are marked and their P&L reaches the check', () => {
  const src = read('server.js');
  assert.match(src, /exitAt < tvBrokerFirstPollAt\)\n\s*\.map\(t => Object\.assign\(\{\}, t, \{ backfilled: true \}\)\);/);
  assert.match(src, /t\.backfilled === true/);
  assert.match(src, /dailyReconciliationCheck\(\{\n\s*preFeedPnl: _preFeedPnl,/);
  assert.match(src, /explainedByPreFeed\) \{[\s\S]{0,500}console\.warn\('\[day-record\] reconciliation: the feed figure leaves out/);
  assert.match(src, /broadcast\(\{ type: 'self-repair', kind: 'daily-reconcile', [^\n]*notice: _notice \}\)/);
});

test('both screens show daily-reconcile as a check, never as "Self-repair"', () => {
  const live = read('renderer/design/ui_kits/payoutpartner/live-ws.js');
  assert.match(live, /case 'self-repair': if \(m\.kind === 'daily-reconcile'\) \{ alertUser\('⚠ ' \+ \(m\.notice/);
  const app = read('renderer/app.js');
  assert.match(app, /msg\.kind === 'daily-reconcile'\) L\.push\('⚠ DAY CHECK — '/);
});
