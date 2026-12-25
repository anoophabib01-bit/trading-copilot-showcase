'use strict';
// 2026-11-05 Race to payout: the account's balance between its trailing floor and its target,
// with the Rules-you path (same trades, the rule-breaking ones left out).
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../renderer/design/ui_kits/payoutpartner/race-math.js');

const days = [
  { iso: '2026-11-02', d: '2/11/2026', pnl: -78, n: 4 },
  { iso: '2026-11-03', d: '3/11/2026', pnl: -16, n: 3 },
  { iso: '2026-11-04', d: '4/11/2026', pnl: 1493, n: 6 },
];
const trades = [
  { iso: '2026-11-02', pnl: -100, mistake: 'oversize', g: 'C' },
  { iso: '2026-11-02', pnl: 22, mistake: '—', g: 'A' },
  { iso: '2026-11-04', pnl: 2799, mistake: 'oversize', g: 'B' },
  { iso: '2026-11-04', pnl: -1306, mistake: '—', g: 'D' },
];

test('the balance path starts at the account start and adds each logged day', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398 });
  assert.deepEqual(r.points.map((p) => p.bal), [99922, 99906, 101399]);
  assert.equal(r.toTarget, 4601);
  assert.equal(r.cushion, 3001);
});

test('Rules-you keeps only the trades with no rule flag; a day with no trade rows keeps its own P&L', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398 });
  assert.deepEqual(r.points.map((p) => p.rulesPnl), [22, -16, -1306]);
  assert.deepEqual(r.points.map((p) => p.rules), [100022, 100006, 98700]);
  assert.deepEqual(r.points.map((p) => p.cost), [100, 0, -2799], 'cost = rules-you minus you; negative means the breaks made money');
  assert.equal(r.cost, -2699);
});

test('the floor trails the best close and ends at the account’s real floor', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398 });
  // best close 101,399 − floor 98,398 = a 3,001 drawdown
  assert.deepEqual(r.points.map((p) => p.floor), [96999, 96999, 98398]);
  assert.equal(r.floorStart, 96999);
});

test('no floor is drawn when the account has none, and nothing is made up', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: null });
  assert.ok(r.points.every((p) => p.floor == null));
  assert.equal(r.cushion, null);
  assert.equal(R.race({ days: [], trades: [], start: 100000, target: 106000, floorNow: 98000 }), null);
});

test('each day carries its grades in trade order, and a day grade from the average', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398 });
  assert.deepEqual(r.points.map((p) => p.grades), [['C', 'A'], [], ['B', 'D']]);
  assert.deepEqual(r.points.map((p) => p.grade), ['B', null, 'C']);
});

test('a window shows only its days, on the balance the account really had', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398, from: '2026-11-04' });
  assert.deepEqual(r.points.map((p) => p.iso), ['2026-11-04']);
  assert.equal(r.points[0].bal, 101399);
  assert.equal(r.openBal, 99906, 'where the window started');
  assert.equal(r.cost, -2799, 'cost counts only the window');
});

test('To target and Cushion use the account’s real balance when it has one, so they match the left panel', () => {
  const r = R.race({ days, trades, start: 100000, target: 106000, floorNow: 98398, balanceNow: 101374.5 });
  assert.equal(r.toTarget, 4625.5);
  assert.equal(r.cushion, 2976.5);
});

test('the Equity view on Money is Race to payout, linked to the calendar, and trades carry their grade', () => {
  const fs = require('node:fs'), path = require('node:path');
  const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
  const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
  const j = read('v2-journal.jsx');
  const at = j.indexOf("if(part==='perf')return"), card = j.slice(at, j.indexOf('\n', at));
  assert.match(card, /<Calendar days=\{dayRows\} compact sel=\{selDay\} onPick=\{setSelDay\}\/>/);
  assert.match(card, /view==='equity'\?<PPRaceToPayout from=\{[^}]*\} sel=\{selDay\} onSel=\{setSelDay\}\/>/);
  assert.match(read('TabJournal.jsx'), /onClick=\{d&&onPick\?\(\)=>onPick\(d\.iso\):undefined\}/);
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('src="race-math.js"') > 0 && html.indexOf('src="v3-race.jsx"') > html.indexOf('src="race-math.js"'));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8'), /g: typeof t\.g === 'string' \? t\.g : null/);
  const race = read('v3-race.jsx');
  assert.match(race, /Not enough data yet/, 'an honest empty state');
  assert.doesNotMatch(race, /#[0-9a-fA-F]{3,6}\b/, 'tokens only, no raw colours');
});
