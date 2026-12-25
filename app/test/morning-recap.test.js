'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const mr = require('../morning-recap');

const day = (o) => Object.assign({ date: '2026-11-02', dow: 1, n: 4, pnl: -52, disc: 70, best: 20, worst: -35, maxSize: 3,
  wins: 1, losses: 3, revenge: 0, flips: 0, medHold: 400, over15: 0, avgWin: 20, avgLoss: -15 }, o);

test('the recap reads the last traded day before today, not today', () => {
  const hist = [day({ date: '2026-10-30' }), day({ date: '2026-11-03', pnl: 99 }), day({ date: '2026-11-02', pnl: -52 })];
  const r = mr.buildMorningRecap({ hist, dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.equal(r.kind, 'recap');
  assert.equal(r.date, '2026-11-02');
  assert.equal(r.stats.find((s) => s.k === 'P&L').v, -52);
});

test('a new trader with no past day gets a welcome with the quote, not an empty recap', () => {
  const r = mr.buildMorningRecap({ hist: [day({ date: '2026-11-03' })], dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.equal(r.kind, 'welcome');
  assert.ok(r.quote.text && r.quote.src);
});

test('a habit repeated across recent days becomes the one fix', () => {
  const hist = [day({ date: '2026-10-29', n: 25 }), day({ date: '2026-10-30', n: 22 }), day({ date: '2026-11-02', n: 5 })];
  const r = mr.buildMorningRecap({ hist, dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.equal(r.focus.repeat, true);
  assert.match(r.focus.text, /over your 20 cap/);
  assert.match(r.focus.text, /2 of the last 3 days/);
});

test('starting size never goes above the size cap, and shrinks after a big single loss', () => {
  const big = mr.buildMorningRecap({ hist: [day({ worst: -500, maxSize: 6 })], dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.equal(big.size.size, 2);
  const calm = mr.buildMorningRecap({ hist: [day({ worst: -20, maxSize: 9 })], dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.ok(calm.size.size <= 4);
});

test('the last two exits come latest first, and the quote stays the same all day', () => {
  const dayTrades = { '2026-11-02': [{ x: 1, side: 'LONG', ep: 1, xp: 2, pnl: 5 }, { x: 3, side: 'SHORT', ep: 1, xp: 2, pnl: -5 }, { x: 2, side: 'LONG', pnl: 1 }] };
  const a = mr.buildMorningRecap({ hist: [day({})], dayTrades, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.deepEqual(a.last.map((t) => t.x), [3, 2]);
  const b = mr.buildMorningRecap({ hist: [day({})], dayTrades, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.deepEqual(a.quote, b.quote);
});

test('a green day with a broken process is called out, not praised', () => {
  const r = mr.buildMorningRecap({ hist: [day({ pnl: 300, disc: 40, flips: 2 })], dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.equal(r.verdict, 'Process broke');
  assert.match(r.read, /paid you for bad habits/);
});

// Server and screen wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
test('the server answers morning-recap-get from the active account, and V3 loads the pop-up', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /case 'morning-recap-get':/);
  assert.match(src, /dataLoad\('gr_history__' \+ slot\)/);
  assert.match(fs.readFileSync(path.join(UI, 'live-ws.js'), 'utf8'), /getMorningRecap: function/);
  assert.match(fs.readFileSync(path.join(UI, 'Workspace live.html'), 'utf8'), /src="v3-morning\.jsx"/);
  const jsx = fs.readFileSync(path.join(UI, 'v3-morning.jsx'), 'utf8');
  assert.match(jsx, /pp\.morning\./, 'shown once per account per day');
  assert.match(jsx, /Choose where to keep your data/, 'waits for the first-run data folder question');
});

test('the one fix is never a note about the last day of the week', () => {
  const r = mr.buildMorningRecap({ hist: [day({ dow: 1, medHold: 35 })], dayTrades: {}, today: '2026-11-03', sizeCap: 4, dayStop: 400 });
  assert.doesNotMatch(r.focus.text, /lower-volume/);
  assert.match(r.focus.text, /Median hold/);
});

test('the pop-up is short: the essentials up front, everything else behind Show details', () => {
  const jsx = fs.readFileSync(path.join(UI, 'v3-morning.jsx'), 'utf8');
  const front = jsx.slice(jsx.indexOf("Today's one fix</div>"), jsx.indexOf('{more&&'));
  assert.match(front, /Start at /);
  assert.doesNotMatch(front, /Last 2 trades|What went wrong|r\.stats\.map/);
  assert.match(jsx, /Show details/);
});
