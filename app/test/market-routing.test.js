// node --test test/market-routing.test.js
// Forex desk F1 Task 7: default symbols and point values come from the market profile, not from a literal at the
// call site. F1 changes NO number: every value pinned below is what the code gave before the change (2026-11-16).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sw = require('../size-words');

test('server: default symbols come from the profile, MNQ first', () => {
  assert.deepEqual(sw.defaultSymbols(), ['MNQ', 'MGC']);
  assert.equal(sw.defaultSymbol(), 'MNQ');
});

function inPage(win) {
  const ctx = { window: win };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'size-words.js'), 'utf8'), ctx);
  return win.SizeWords;
}
test('page: futures symbols until the server sends a profile, then the profile', () => {
  const win = {};
  const p = inPage(win);
  assert.deepEqual(Array.from(p.defaultSymbols()), ['MNQ', 'MGC']);
  assert.equal(p.defaultSymbol(), 'MNQ');
  win.__ppMarket = { market: 'futures', defaultSymbols: ['MNQ', 'MGC'] };
  assert.equal(p.defaultSymbol(), 'MNQ');
});

test('playbook mistakes: no point value given still prices at $2 a point (MNQ)', () => {
  const M = require('../playbook-mistakes');
  const rows = [{ playbook: 'A', day: '2026-11-16', outcome: 'stop', points: -10, bars: 4, contracts: 2, entry: 100, stop: 90, target: 120, riskPoints: 10 }];
  const implicit = M.summarise(rows, { commissionPerContractPerSide: 0.95 });
  const explicit = M.summarise(rows, { pointValue: 2, commissionPerContractPerSide: 0.95 });
  assert.deepEqual(implicit, explicit);
});
