// X41 (2026-11-21): "[day-record] SELF-HEAL: N folded trade(s)… missing" fired on EVERY closed trade, because the heal
// ran before the normal write on the poll where the trade closed. The heal now leaves out the trades that closed on this
// poll (the normal path writes them a few lines later); a real miss (restart, a failed write) is still healed and logged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { healCandidates } = require('../tv-broker-feed.js');

const t1 = { at: 1, pnl: 10, size: 1 }, t2 = { at: 2, pnl: -5, size: 1 }, t3 = { at: 3, pnl: 7, size: 2 };

test('a trade that closed on THIS poll is not a heal candidate (the normal path writes it)', () => {
  const trades = [t1, t2, t3];
  // t3 closed on this poll: the list grew from 2 to 3 and the count went up.
  assert.deepEqual(healCandidates([t1, t2, t3], { trades, prevTradesLen: 2, tradeCount: 3, prevTradeCount: 2 }), [t1, t2]);
});

test('a trade from an EARLIER poll that is missing is still a candidate (restart / failed write: heal and log)', () => {
  const trades = [t1, t2];
  // nothing new this poll: every fold row stays a candidate, so a real miss still heals and logs.
  assert.deepEqual(healCandidates([t1, t2], { trades, prevTradesLen: 2, tradeCount: 2, prevTradeCount: 2 }), [t1, t2]);
});

test('a restored count with no growth excludes nothing (the 2026-08-26 restart case)', () => {
  assert.deepEqual(healCandidates([t1], { trades: [t1], prevTradesLen: 1, tradeCount: 1, prevTradeCount: 1 }), [t1]);
});

test('bad or missing inputs exclude nothing (never hide a heal by accident)', () => {
  assert.deepEqual(healCandidates([t1, t2], {}), [t1, t2]);
  assert.deepEqual(healCandidates([t1, t2], { trades: null, prevTradesLen: 0, tradeCount: 2, prevTradeCount: 0 }), [t1, t2]);
  assert.deepEqual(healCandidates(null, { trades: [t1] }), []);
});

test('server.js feeds the heal only healCandidates(...), with the same slice the normal path writes', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /const recordableFold = tvBrokerFeed\.healCandidates\(todayFoldReal, \{ trades: tvBrokerFeedState\.trades, prevTradesLen, tradeCount: tvBrokerFeedState\.tradeCount, prevTradeCount \}\)\s*\n\s*\.filter\(t => tvBrokerFeed\.isWritableFoldedTrade\(t\)\);/);
  assert.match(src, /const newTrades = tvBrokerFeedState\.trades\.slice\(prevTradesLen\);/, 'the normal path writes exactly that slice');
});
