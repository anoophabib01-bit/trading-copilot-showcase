// node --test test/no-ai-cloud-check.test.js
// Stage 1 (2026-11-29): on a cloud desk "Can I trade now?" states where the trader stands against their own rules,
// inside or outside each one. Never a verdict: no ticks and crosses, no "go", no "you can trade".
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const na = require('../no-ai-answers');

const NOW = Date.UTC(2026, 10, 27, 14, 0, 0);
const fields = (o) => Object.keys(o).map((k) => ({ field: k, value: o[k] }));
function ctx(over) {
  const o = Object.assign({ session: { name: 'London', startMin: 810, endMin: 900 }, trades: 2, pnl: -36, lastExitAt: null,
    rules: { tradesPerSession: 3, tradesPerDay: 5, dayStopUsd: 400, perTradeStopUsd: 100, breakMinutes: 15, maxHoldMinutes: 30 } }, over);
  return {
    rulebook: { cloud: true, activeStyle: 'standard', session: o.session,
      styles: { standard: { today: { trades: o.trades, sessionTrades: 0, pnl: o.pnl }, fields: fields(o.rules) } },
      combined: { trades: o.trades, pnl: o.pnl } },
    windows: 'windows' in o ? o.windows : [{ name: 'London', startMin: 810, endMin: 900 }],
    nextNews: 'nextNews' in o ? o.nextNews : null,
    gate: { ok: true, bias: 'bullish', confirmation: 'confirmed' },
    lastExitAt: o.lastExitAt, nowMs: NOW,
  };
}
const VERDICT = /\bgo\b|no.?go|\byou (can|may|should|shouldn'?t|cannot|can't)\b|green light|clear to|all clear|good to|safe to|✓|✗|\bok\b|allowed|permitted/i;
const QUESTIONS = ['Can I trade now?', 'can i trade', 'should I take this trade?', 'go/no-go', 'Run the full pre-session GO/NO-GO checklist.', 'debate this'];

test('cloud: everything inside the rules is stated as facts, with what is left', () => {
  const a = na.answer('Can I trade now?', ctx());
  assert.equal(a, [
    'Inside your rules right now:',
    '• Trading window: London is open',
    '• Trades today: 2 of 5 used, 3 left',
    '• Day stop: $364 of $400 left',
    '• Break: none running',
    'Outside your rules right now: nothing.',
    'The decision on the trade is yours.',
  ].join('\n'));
});

test('cloud: what is outside the rules is listed under Outside, with the same plain facts', () => {
  const a = na.answer('Can I trade now?', ctx({ session: null, trades: 5, pnl: -400, lastExitAt: NOW - 6 * 60000 }));
  assert.equal(a, [
    'Inside your rules right now: nothing.',
    'Outside your rules right now:',
    '• Trading window: none is open',
    '• Trades today: 5 of 5 used, none left',
    '• Day stop: reached ($400)',
    '• Break: running, 9 of 15 min left',
    'The decision on the trade is yours.',
  ].join('\n'));
});

test('cloud: a break that has run out, and a profit day, are inside', () => {
  const a = na.answer('Can I trade now?', ctx({ pnl: 250, lastExitAt: NOW - 16 * 60000 }));
  assert.match(a, /• Day stop: \$400 of \$400 left/);
  assert.match(a, /• Break: none running/);
  assert.match(a, /Outside your rules right now: nothing\./);
});

test('cloud: a rule the trader has not set is named as not set, never judged and never given a number', () => {
  const a = na.answer('Can I trade now?', ctx({ rules: { tradesPerDay: null, dayStopUsd: null, breakMinutes: null }, windows: [], session: null, lastExitAt: NOW - 60000 }));
  assert.equal(a, [
    'Inside your rules right now: nothing.',
    'Outside your rules right now: nothing.',
    'Not set: trading window, trades per day, day stop, break.',
    'The decision on the trade is yours.',
  ].join('\n'));
});

test('cloud: with the window rule off (every cloud starter rulebook) the default sessions are not the trader\'s rule', () => {
  for (const session of [null, { name: 'London', startMin: 810, endMin: 900 }]) {
    const a = na.answer('Can I trade now?', Object.assign(ctx({ session }), { windowRule: false }));
    assert.doesNotMatch(a, /Trading window:/);
    assert.match(a, /\nNot set: trading window\.\n/);
  }
});

test('cloud: news is shown as a fact after the rules; the chart gate is not part of this answer', () => {
  const a = na.answer('Can I trade now?', ctx({ nextNews: { title: 'CPI', time: '18:00' } }));
  assert.match(a, /\nNews: CPI at 18:00 IST\n/);
  assert.doesNotMatch(a, /Gate|bullish|bearish|bias/i);
});

test('cloud: no question in this family ever gets go or no-go wording, in any state', () => {
  const states = [ctx(), ctx({ session: null, trades: 5, pnl: -400, lastExitAt: NOW - 60000 }), ctx({ rules: {}, windows: [], session: null }), ctx({ nextNews: { title: 'CPI', time: '18:00' } })];
  for (const q of QUESTIONS) for (const c of states) {
    const r = na.reply(q, c);
    assert.equal(r.kind, 'check', q);
    assert.doesNotMatch(r.text, VERDICT, q + '\n' + r.text);
    assert.match(r.text, /^Inside your rules right now:/, q);
    assert.match(r.text, /Outside your rules right now:/, q);
    assert.match(r.text, /The decision on the trade is yours\.$/, q);
  }
});

test('cloud: with no rules to read it says so', () => {
  assert.equal(na.answer('Can I trade now?', { rulebook: { cloud: true, styles: {} } }), "I can't read your rules right now. They're on the Rules tab.");
});

test('the owner\'s app keeps its rules check word for word', () => {
  const c = ctx(); c.rulebook.cloud = false;
  assert.equal(na.answer('Can I trade now?', c), [
    'Rules check:', '✓ London window is open', '✓ Trades: 2 of 5 used', '✓ Day stop room: $364 of $400',
    '• Gate (15M): bullish, 1H confirms.', 'The decision on the trade is yours.',
  ].join('\n'));
});
