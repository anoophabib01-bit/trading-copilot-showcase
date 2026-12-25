'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { build, streak, pace, GATE_DAYS } = require('../core/comeback.js');

const fees = [
  { id: 'f1', date: '2026-02-04', firm: 'Lucid', size: '50K', cost: 65, status: 'blown' },
  { id: 'f2', date: '2026-02-14', firm: 'Apex', size: '50K', cost: 35, status: 'blown' },
  { id: 'f3', date: '2026-04-05', firm: 'Lucid', size: '50K', cost: 100, status: 'passed' },
  { id: 'f4', date: '2026-04-05', firm: 'Lucid', size: '50K', cost: 0, status: 'funded' },
];
// Every account ever: sizing up into a loss cost the most, then giving a green day back, then no stop.
const lifetimeTrades = {
  '2026-02-05': [{ pnl: -300, flags: ['no-stop'] }, { pnl: 50, flags: [] }],
  '2026-02-06': [{ pnl: -900, flags: [] }],
  '2026-02-07': [{ pnl: -400, flags: [] }],
};
const lifetimeDays = [
  { date: '2026-02-05', pnl: -250, peak: 0 },
  { date: '2026-02-06', pnl: -900, peak: 0, sizedUpIntoLoss: true },
  { date: '2026-02-07', pnl: -400, peak: 120 },
];
const day = (d, flags, gr) => [d, flags, gr];
// The account being traded now, oldest first.
function current(days) {
  const trades = {}, gr = [];
  days.forEach(([d, flags, g]) => { trades[d] = [{ pnl: 10, flags: flags || [] }]; gr.push(Object.assign({ date: d, pnl: 10, peak: 10 }, g || {})); });
  return { trades, gr };
}

test('the debt: what was spent, what came back, what is left', () => {
  const b = build({ fees, payouts: [{ date: '2026-05-01', amount: 50 }], today: '2026-05-10' });
  assert.deepEqual([b.debt.spent, b.debt.recovered, b.debt.left, b.debt.pct, b.debt.accounts, b.debt.blown], [200, 50, 150, 25, 4, 2]);
});

test('recovery never reads above 100% and nothing spent is 0%', () => {
  assert.equal(build({ fees, payouts: [{ amount: 900 }], today: '2026-05-10' }).debt.pct, 100);
  assert.equal(build({ fees: [], payouts: [], today: '2026-05-10' }).debt.pct, 0);
});

test('the pace: how often an account is bought, what that costs a month, how long each lasted', () => {
  const p = pace(fees, '2026-05-10');
  assert.equal(p.everyDays, 20);          // 60 days from the first purchase to the last, 3 gaps
  assert.equal(p.perMonth, 101);          // $200 over 60 days
  assert.deepEqual(p.lasted.f1, { days: 10, toNext: true });
  assert.deepEqual(p.lasted.f4, { days: 35, toNext: false });
});

test('one account bought has no pace yet', () => {
  assert.equal(pace([fees[0]], '2026-05-10').everyDays, null);
});

test('the habits are the three costliest mistakes across every account, with a title', () => {
  const b = build({ fees, payouts: [], lifetimeTrades, lifetimeDays, today: '2026-05-10' });
  assert.deepEqual(b.habits.map((h) => [h.key, h.usd]), [['size-up-into-loss', -900], ['giveback', -400], ['no-stop', -300]]);
  assert.equal(b.habits[0].title, 'Sizing up while losing');
});

test('a streak counts clean traded days on the current account, newest first, and stops at the last break', () => {
  const c = current([day('2026-05-01', ['no-stop']), day('2026-05-02'), day('2026-05-03'), day('2026-05-04')]);
  assert.deepEqual(streak('no-stop', c.trades, c.gr), { days: 3, lastBroken: '2026-05-01', traded: 4 });
  const d = current([day('2026-05-01'), day('2026-05-02', [], { sizedUpIntoLoss: true })]);
  assert.deepEqual(streak('size-up-into-loss', d.trades, d.gr), { days: 0, lastBroken: '2026-05-02', traded: 2 });
  const g = current([day('2026-05-01', [], { peak: 200, pnl: -50 }), day('2026-05-02')]);
  assert.equal(streak('giveback', g.trades, g.gr).days, 1);
});

test('an account with no traded days has no streak, and nothing broken', () => {
  assert.deepEqual(streak('no-stop', {}, []), { days: 0, lastBroken: null, traded: 0 });
});

test('the next account is earned when every habit has held for the gate, or the fees are back', () => {
  const clean = current(Array.from({ length: GATE_DAYS }, (_, i) => day('2026-05-' + String(i + 1).padStart(2, '0'))));
  const held = build({ fees, payouts: [], lifetimeTrades, lifetimeDays, activeTrades: clean.trades, activeGr: clean.gr, today: '2026-05-20' });
  assert.deepEqual([held.gate.open, held.gate.by, held.gate.have], [true, 'streaks', GATE_DAYS]);

  const short = current([day('2026-05-01'), day('2026-05-02')]);
  const notYet = build({ fees, payouts: [], lifetimeTrades, lifetimeDays, activeTrades: short.trades, activeGr: short.gr, today: '2026-05-20' });
  assert.deepEqual([notYet.gate.open, notYet.gate.have], [false, 2]);

  const paid = build({ fees, payouts: [{ amount: 200 }], lifetimeTrades, lifetimeDays, today: '2026-05-20' });
  assert.deepEqual([paid.gate.open, paid.gate.by], [true, 'recovered']);
});

test('no mistakes on record: no habits, and the gate does not open by default', () => {
  const b = build({ fees, payouts: [], lifetimeTrades: {}, lifetimeDays: [], today: '2026-05-20' });
  assert.deepEqual([b.habits.length, b.gate.open], [0, false]);
});

test('firms are listed with what each cost and how many passed', () => {
  const b = build({ fees, payouts: [], today: '2026-05-10' });
  assert.deepEqual(b.firms.map((f) => [f.firm, f.accounts, f.cost, f.passed]), [['Lucid', 3, 165, 2], ['Apex', 1, 35, 0]]);
});

test('the desk state carries the board, the page shows it with the ledger, and the flows feed it', () => {
  const fs = require('fs'); const path = require('path');
  const app = path.join(__dirname, '..'); const ui = path.join(app, 'renderer', 'design', 'ui_kits', 'payoutpartner');
  assert.match(fs.readFileSync(path.join(app, 'pp-state.js'), 'utf8'), /comeback = comebackCore\.build\(\{/);
  assert.match(fs.readFileSync(path.join(ui, 'live-data.js'), 'utf8'), /PP\.comeback = s\.comeback \|\| null/);
  const clean = fs.readFileSync(path.join(ui, 'Clean.jsx'), 'utf8');
  assert.match(clean, /\{CB\?<PPComeback c=\{PP\.comeback\} fees=\{costRaw\?costRaw\.fees:\[\]\}\/>:<>/);
  assert.ok(clean.indexOf('<PPComeback') < clean.indexOf('id="pp-cost-ledger"'), 'the ledger sits under the board');
  const html = fs.readFileSync(path.join(ui, 'Workspace live.html'), 'utf8');
  assert.ok(html.includes('v3-comeback.jsx'));
  const board = fs.readFileSync(path.join(ui, 'v3-comeback.jsx'), 'utf8');
  for (const part of ['Fees recovered', 'Accounts bought', 'clean day', 'When you keep every rule', 'Earn the next account']) assert.ok(board.includes(part), part);
  // the journey starts when an evaluation ends without one; a repeated breach does not archive twice
  assert.match(fs.readFileSync(path.join(app, 'server.js'), 'utf8'), /if \(!journey && \(action === 'eval-breach' \|\| action === 'eval-cleared'\) && msg\.slotId\)/);
  assert.match(fs.readFileSync(path.join(ui, 'live-ws.js'), 'utf8'), /if \(list\.some\(same\)\) return \{ ok: true, skipped: 'duplicate' \}/);
});
