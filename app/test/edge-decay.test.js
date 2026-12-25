'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { edgeDecay, judge, RECENT, MIN_BASE } = require('../core/edge-decay.js');

let clock = 0;
// `pattern` is a string of W and L; each trade is `size` contracts and wins or loses `usd` per contract.
function trades(pattern, o) {
  const opt = Object.assign({ size: 1, win: 100, loss: 100, playbook: null }, o);
  return pattern.split('').map((c) => ({ t: ++clock, size: opt.size, playbook: opt.playbook, pnl: (c === 'W' ? opt.win : -opt.loss) * opt.size }));
}
const rep = (s, n) => new Array(n + 1).join(s);

test('too few decided trades is no finding', () => {
  const j = judge(trades(rep('W', RECENT + MIN_BASE - 1)));
  assert.deepEqual([j.verdict, j.n, j.need], ['insufficient', RECENT + MIN_BASE - 1, RECENT + MIN_BASE]);
});

test('a record that paid and still pays is holding', () => {
  assert.equal(judge(trades(rep('WWL', 20))).verdict, 'holding');
});

test('a record that paid, then lost far more than a losing run explains, has decayed', () => {
  const j = judge(trades(rep('WWWL', 10)).concat(trades(rep('L', RECENT))));
  assert.equal(j.verdict, 'decayed');
  assert.equal(j.recent.n, RECENT);
  assert.equal(j.base.n, 40);
});

test('a record that paid and is losing lately, within an ordinary run, is weaker', () => {
  // Earlier: 60% wins at 1:1. Recent 15: 7 wins, 8 losses - losing, but the interval still reaches 60%.
  const j = judge(trades(rep('WWWLL', 8)).concat(trades('WLWLWLWLWLWLWLL')));
  assert.equal(j.verdict, 'weaker');
});

test('a record that never paid has no edge to lose', () => {
  assert.equal(judge(trades(rep('WLL', 15))).verdict, 'no-edge');
});

test('money is per contract, so one big losing bet does not decide it', () => {
  // Recent: fourteen 1-lot winners and one 20-lot loser. Per trade that is a loss; per contract it still pays.
  const recent = trades(rep('W', 14)).concat(trades('L', { size: 20 }));
  const j = judge(trades(rep('WWL', 10)).concat(recent));
  assert.equal(j.verdict, 'holding');
});

test('scratch trades, unsized rows and unreadable rows are not counted', () => {
  const good = trades(rep('WWL', 20));
  const j = judge(good.concat([{ t: 1, size: 1, pnl: 0 }, { t: 2, size: 0, pnl: 50 }, { t: 3, pnl: 50 }, null, { t: 'x', size: 1, pnl: 5 }]));
  assert.equal(j.n, 60);
});

test('trades are compared in time order, whatever order they arrive in', () => {
  const rows = trades(rep('WWWL', 10)).concat(trades(rep('L', RECENT)));
  assert.equal(judge(rows.slice().reverse()).verdict, 'decayed');
});

test('each playbook with enough trades gets its own line; thin ones are left out', () => {
  const rows = trades(rep('WWWL', 10), { playbook: 'B' }).concat(trades(rep('L', RECENT), { playbook: 'B' }), trades('WWL', { playbook: 'A' }));
  const e = edgeDecay(rows);
  assert.deepEqual(e.playbooks.map((p) => [p.playbook, p.verdict]), [['B', 'decayed']]);
  assert.equal(e.lines.length, 2);
  assert.match(e.lines[1], /^Playbook B has stopped paying/);
});

test('the lines state both samples and their sizes', () => {
  const e = edgeDecay(trades(rep('WWWL', 10)).concat(trades(rep('L', RECENT))), 'contract');
  assert.match(e.lines[0], /last 15 trades −\$100 per contract at 0% wins, against \$50 at 75% over the 40 before/);
});

test('the size word comes from the market profile, never written in here', () => {
  const e = edgeDecay(trades(rep('WWL', 20)), 'lot');
  assert.match(e.lines[0], /per lot at/);
});

test('no trades at all still answers, as not enough', () => {
  const e = edgeDecay([]);
  assert.equal(e.all.verdict, 'insufficient');
  assert.match(e.lines[0], /not enough decided trades/);
});
