'use strict';
// The Review tab reads insights.odds and insights.edge (v3-parity.jsx PPSurvival). These pin that
// buildInsights carries both from the same inputs a cloud desk has: closed days and trade rows, no bars.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildInsights } = require('../core/insights.js');

const day = (i, pnl) => ({ date: '2026-10-' + String(i + 1).padStart(2, '0'), pnl });
const days = [400, -600, 250, -300, 500, -900, 150, 300, -200, 700, -450, 100].map((p, i) => day(i, p));
const account = { balance: 50800, floor: 48000, target: 53000, trail: { buffer: 2000, lock: 50100 } };

test('insights carry the account odds, with today left out of the replayed days', () => {
  const today = day(12, 800);
  const I = buildInsights({ days: days.concat([today]), tradeRows: [], account, today: today.date, todayPnl: 800 });
  assert.equal(I.odds.n, 12);
  assert.ok(I.odds.pass > 0 && I.odds.bust > 0);
  assert.ok(I.odds.lever.keepPass > I.odds.lever.backPass);
  assert.equal(I.odds.lines.length, 3);
});

test('no account figures, no odds block', () => {
  assert.equal(buildInsights({ days, tradeRows: [] }).odds, null);
  assert.equal(buildInsights({ days, tradeRows: [], account: Object.assign({}, account, { balance: 47000 }) }).odds, null);
});

test('insights carry the edge check, in the market\'s own size word', () => {
  const rows = [];
  for (let i = 0; i < 60; i++) rows.push({ t: i + 1, size: 1, pnl: i % 3 === 2 ? -100 : 100 });
  const I = buildInsights({ days, tradeRows: rows, sizeUnit: 'lot' });
  assert.equal(I.edge.all.verdict, 'holding');
  assert.match(I.edge.lines[0], /per lot/);
});

test('the Review tab shows both blocks', () => {
  const jsx = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-parity.jsx'), 'utf8');
  assert.match(jsx, /I\.odds&&I\.odds\.lines\.length/);
  assert.match(jsx, /I\.edge&&I\.edge\.lines\.length/);
});
