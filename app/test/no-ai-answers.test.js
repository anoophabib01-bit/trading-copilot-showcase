'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const na = require('../no-ai-answers');

const ctx = {
  rulebook: {
    activeStyle: 'standard', session: null, firmName: 'Lucid Trading · LucidFlex 25K',
    firm: [{ key: 'drawdown', value: 1000, live: 900, liveLabel: 'room left today' }, { key: 'profitTarget', value: 1250, live: 1350, liveLabel: 'to go' }],
    styles: {
      standard: { today: { trades: 1, sessionTrades: 0, pnl: -36 }, fields: [
        { field: 'tradesPerSession', value: 3 }, { field: 'tradesPerDay', value: 5 }, { field: 'dayStopUsd', value: 400 },
        { field: 'perTradeStopUsd', value: 100 }, { field: 'breakMinutes', value: 15 }, { field: 'maxHoldMinutes', value: 30 }] },
      scalper: { today: { trades: 2, sessionTrades: 0, pnl: 60 }, fields: [] },
    },
    combined: { trades: 3, pnl: 24, maxSize: 2 },
  },
  receipts: [{ headline: 'SHORT 2 MNQ · +$62 · 1m 01s', checks: [{ ok: false, label: 'Inside your trading window' }, { ok: true, label: 'Size 2 of 4' }] }],
  nextNews: { title: 'Congressional Elections', time: '20:46' },
  windows: [{ name: 'London', startMin: 810, endMin: 900 }, { name: 'NY', startMin: 1200, endMin: 1320 }],
};

test('how am I doing answers from the day\'s numbers', () => {
  const a = na.answer('how am I doing today?', ctx);
  assert.match(a, /3 trades/);
  assert.match(a, /\+\$24/);
  assert.match(a, /\$900/);
});

test('limits come from the active style', () => {
  const a = na.answer('what are my limits', ctx);
  assert.match(a, /Standard/);
  assert.match(a, /3 per session/);
  assert.match(a, /5 per day/);
  assert.match(a, /\$400/);
  assert.match(a, /1 of 5/);
});

test('trades today lists each receipt with its misses', () => {
  const a = na.answer('show my trades today', ctx);
  assert.match(a, /SHORT 2 MNQ · \+\$62/);
  assert.match(a, /missed: Inside your trading window/);
});

test('news and windows are answered', () => {
  assert.match(na.answer('any news coming?', ctx), /Congressional Elections at 20:46/);
  assert.match(na.answer('when can I trade', ctx), /NY 20:00–22:00 IST/);
});

test('a question that needs judgement says what is still available, never a trade idea', () => {
  const a = na.answer('should I go long here?', ctx);
  assert.match(a, /Rules check/);
  assert.match(a, /decision on the trade is yours/i); // X4: the rules check never offers a trade call
  assert.doesNotMatch(a, /\b(buy|go long|enter)\b now/i);
});

test('the one-time notice explains the mode', () => {
  assert.match(na.MODE_NOTICE, /without AI/);
  assert.match(na.MODE_NOTICE, /receipts/);
});

test('missing data degrades to a plain sentence, not an error', () => {
  assert.match(na.answer('how am I doing', {}), /can't read/i);
});

test('an explain-the-rule question gets the sourced firm fact (2026-11-03 knowledge base)', () => {
  const a = require('../no-ai-answers').answer('how does the payout work?', { accountSize: 25000, firm: 'Lucid Trading' });
  assert.match(a, /5 separate days/);
  assert.match(a, /Source:/);
});

test('a how-much-room question still goes to the live numbers, not the rulebook text', () => {
  const a = require('../no-ai-answers').answer('how much drawdown room do I have today', { accountSize: 25000, firm: 'Lucid Trading' });
  assert.doesNotMatch(a, /Source:/);
});

// 2026-11-03 lean brain: with AI on, the app still answers plain factual questions itself.
test('answerIfSure answers plain factual questions from the data', () => {
  assert.match(na.answerIfSure('what are my limits', ctx), /3 per session/);
  assert.match(na.answerIfSure('show my trades today', ctx), /SHORT 2 MNQ/);
  assert.match(na.answerIfSure('when is the next news?', ctx), /Congressional Elections/);
  assert.match(na.answerIfSure('what time is the NY session', ctx), /NY/);
  assert.match(na.answerIfSure('what is an MNQ tick worth', { ...ctx, firm: 'Lucid Trading', accountSize: 25000 }), /\$0\.50/);
});

test('answerIfSure leaves every judgement question to the AI', () => {
  for (const q of [
    'should I take this trade?', 'why did I lose today', 'what do you think of my limits',
    'is this a good setup', 'help me plan the NY session', 'how am I doing today?',
    'can I go long here', 'review my trades today', 'I feel like revenge trading', 'hello',
  ]) assert.equal(na.answerIfSure(q, ctx), null, q);
});

// 2026-11-13: six real messages from DATA/chat_archive got a confident answer to a
// different question (single-word matches on "doing", "break", "today"...). Without
// AI, a wrong answer is worse than "needs AI".
test('messages that only share a word with an intent no longer get that intent', () => {
  const MISFIRES = [
    'hi what are you doing and I want to know this I don\'t understand',
    'Same mistake again and again and today again I oversold with 14 lots, which was not necessary. After coming to break even I was supposed to take a 15-minute gap, which I did not. It has become very frustrating that I make the same mistake again and again.',
    '(auto-debrief — I just uploaded my trading data: 2026-09-07: 1 trades, net $122, disc 50% | 2026-09-08: 29 trades, net $-884, disc 71%, 11 revenge, 7 oversize. Current balance $47698, cushion $-1058.) Pull app_get_data("insights") and coach me on this upload.',
    'Run the full pre-session GO/NO-GO checklist. Read the live chart, get current price and 4H bias, check key level. Issue GO or NO-GO based on account rules and my current mode.',
    'i just lost 2000$ and blow the account because i was watching a movie and did not focus which turn my self intagrety to question. am i capatable to do this?',
  ];
  for (const q of MISFIRES) assert.match(na.answer(q, ctx), /needs AI|didn't catch that|decision on the trade is yours/, q);
});

test('"what is 1hr time doing?" is a chart question, not the day summary', () => {
  const a = na.answer('what is 1hr time doing?', ctx);
  assert.doesNotMatch(a, /3 trades|drawdown room/);
  assert.match(a, /chart/);
});

test('the plain day questions still work after the tightening', () => {
  for (const q of ['how am I doing today?', 'how\'s my day', 'what is my balance', 'how much drawdown room is left', 'how much to my target']) {
    assert.doesNotMatch(na.answer(q, ctx), /needs AI/, q);
  }
});

test('the no-AI notice names the chart answers', () => {
  assert.match(na.MODE_NOTICE, /bias/);
});

// ── 2026-11-13 no dead ends ─────────────────────────────────────────────────
test('every catalogue question routes to a real answer, never the miss', () => {
  for (const e of na.CATALOGUE) assert.notEqual(na.reply(e.q, ctx).kind, 'miss', e.q);
});

test('every catalogue question fits a button, and follow-ups come from the catalogue', () => {
  for (const e of na.CATALOGUE) {
    assert.ok(e.q.length <= 30, e.q);
    for (const r of na.reply(e.q, ctx).replies) assert.ok(na.CATALOGUE.some((x) => x.q === r), e.q + ' offers unknown "' + r + '"');
  }
});

test('an answer offers follow-ups, and never the question just asked', () => {
  const r = na.reply('How is my day going?', ctx);
  assert.equal(r.kind, 'day');
  assert.deepEqual(r.replies, ['Last 5 trades', 'My limits', 'Can I trade now?']);
  assert.ok(!na.reply('My limits', ctx).replies.includes('My limits'));
});

test('a question it cannot match offers the closest ones it can answer', () => {
  const r = na.reply('am i up', ctx);
  assert.equal(r.kind, 'miss');
  assert.equal(r.replies[0], 'How is my day going?');
  assert.equal(r.replies.length, 3);
  assert.match(r.text, /didn't catch that/);
  assert.match(na.reply('i fucked up', ctx).text, /needs AI/);
  assert.equal(na.reply('i fucked up', ctx).replies.length, 3);
  assert.deepEqual(na.closest('zzz'), ['How is my day going?', 'Last 5 trades', 'Can I trade now?']);
});

test('the Debate chip and GO/NO-GO get the rules check, not a verdict', () => {
  const withGate = { ...ctx, gate: { ok: true, bias: 'bearish', confirmation: 'confirmed' } };
  for (const q of ['Should I take a trade right now? Debate it.', 'Can I trade now?',
    'Run the full pre-session GO/NO-GO checklist. Read the live chart, get current price and 4H bias, check key level. Issue GO or NO-GO based on account rules and my current mode.']) {
    const a = na.answer(q, withGate);
    assert.match(a, /✗ No trading window open/, q);
    assert.match(a, /✓ Trades: 1 of 5 used/, q);
    assert.match(a, /✓ Day stop room: \$364 of \$400/, q);
    assert.match(a, /News: Congressional Elections at 20:46 IST/, q);
    assert.match(a, /Gate \(15M\): bearish, 1H confirms/, q);
    assert.doesNotMatch(a, /\b(GO|NO-GO|take it|skip it)\b/, q);
  }
});

test('Power of 3 reports the mechanical phase, or says why it cannot', () => {
  assert.match(na.answer('Power of 3', { po3: { phase: 'MANIPULATION', reason: 'liquidity being swept to 100 (below the range)' } }), /Power of 3 \(15M\): MANIPULATION\nLiquidity being swept/);
  assert.equal(na.answer('Power of 3', { po3: { phase: 'DISTRIBUTION', reason: 'swept to 100, then closed back above 110 — manipulation complete, distributing' } }), 'Power of 3 (15M): DISTRIBUTION\nSwept to 100, then closed back above 110.');
  assert.match(na.answer('po3', { po3: { outside: true } }), /inside your trading windows/);
  assert.match(na.answer('Power of 3', {}), /can't read the chart/);
});

test('why a day went wrong names the core reason, the turning point and the fix', () => {
  const d = { empty: false, primary: { label: 'sizing up immediately after a loss', damage: -1779, shareOfLoss: -77, fix: 'decide the next size before the current trade closes' }, turningPoint: { why: 'trade 4 lost −$526 and trade 5 went from 4 to 15 contracts' } };
  const a = na.answer('why am i failing?', { diagnosis: { date: '2026-09-03', d } });
  assert.match(a, /2026-09-03: sizing up immediately after a loss\.\nCost −\$1,779, 77% of that day's losses\./);
  assert.match(a, /Turning point: trade 4/);
  assert.match(a, /Fix: decide/);
  assert.match(na.answer('Why did my last day go wrong?', { diagnosis: { date: '2026-09-04', d: { empty: false, primary: null } } }), /no loss came from breaking a rule/);
  assert.match(na.answer('what went wrong', {}), /No trades on record/);
});

test('the everyday answers are a few short lines', () => {
  for (const q of ['How is my day going?', 'My limits', 'Can I trade now?', 'Trading windows', 'Next news', 'am i up']) {
    const lines = na.answer(q, ctx).split('\n');
    assert.ok(lines.length <= 7, q);
    for (const l of lines) assert.ok(l.length <= 80, q + ': "' + l + '"');
  }
});
