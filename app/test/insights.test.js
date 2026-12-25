'use strict';
// The Review tab's insights. These pin the handoff's promises: real thresholds, no
// invented percentages, and a losing range is never praised.
const { test } = require('node:test');
const assert = require('node:assert');
const I = require('../core/insights');

const rules = { perTradeMaxLoss: 300, giveback: { armAtProfit: 400, retracePct: 50 }, scorerTradesPerDayLimit: 10 };
const pack = { consistency: { pct: 40 }, drawdown: { amount: 1000 } };

test('red days use the Classic causes, worst money first', () => {
  const r = I.redDays([{ pnl: -100, over: 1 }, { pnl: -500, worst: -400 }, { pnl: 50 }], rules);
  assert.strictEqual(r.total, 2);
  assert.deepStrictEqual(r.rows.map(x => x.cause), ['TAIL-LOSS', 'OVERSIZE']);
});

test('no red days is an empty result, not an error', () => {
  assert.deepStrictEqual(I.redDays([{ pnl: 5 }], rules), { total: 0, rows: [] });
});

test('survival says nothing about win rate under 20 decided trades', () => {
  const s = I.survival(Array(19).fill({ pnl: 10 }), rules, pack, 400);
  assert.strictEqual(s.winRate, null);
  assert.strictEqual(s.decided, 19);
});

test('survival counts stops to the day limit and the drawdown', () => {
  const rows = [...Array(10).fill({ pnl: 10 }), ...Array(10).fill({ pnl: -10 })];
  const s = I.survival(rows, rules, pack, 400);
  assert.strictEqual(s.winRate, 0.5);
  assert.strictEqual(s.stopsToDay, 2);
  assert.strictEqual(s.stopsToDrawdown, 4);
});

test('consistency uses the pack limit, and no profit is never shown as 0%', () => {
  assert.deepStrictEqual(I.consistency([{ pnl: 200 }, { pnl: 300 }], pack), { limit: 40, best: 300, pct: 60 });
  assert.deepStrictEqual(I.consistency([{ pnl: -5 }], pack), { limit: 40, noGreenDay: true });
  assert.strictEqual(I.consistency([{ pnl: 100 }, { pnl: -300 }], pack).pct, null);
  assert.strictEqual(I.consistency([{ pnl: 5 }], {}), null);
});

test('consistency is an evaluation rule only', () => {
  assert.strictEqual(I.buildInsights({ days: [{ pnl: 5 }], pack, stage: 'FUNDED' }).consistency, null);
});

test('a losing range is never praised', () => {
  const s = I.summary([{ pnl: -500, date: '2026-10-01', worst: -400 }], rules, new Set(), 1000);
  const text = s.lines.join(' ') + s.do + s.dont;
  assert.ok(!/doable|great|well done|good job|nice/i.test(text));
  assert.match(s.lines[0], /net −\$500/);
});

test('a green day on a weak process is called out', () => {
  const day = { pnl: 100, date: '2026-10-01', disc: 10, wins: 1, avgWin: 100, losses: 1, avgLoss: -300, worst: -300 };
  assert.match(I.summary([day], rules, new Set(), null).lines.join(' '), /weak process/);
});

test('the summary keeps to three lines over the last 7 days', () => {
  const days = Array.from({ length: 12 }, (_, i) => ({ pnl: -10, date: '2026-10-' + String(i + 10), disc: 90 }));
  const s = I.summary(days, rules, new Set(), 500);
  assert.ok(s.lines.length <= 3);
  assert.match(s.lines[0], /^7 days logged/);
});
