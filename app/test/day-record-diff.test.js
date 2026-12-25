// node --test test/day-record-diff.test.js
// An identical day re-roll (the SELF-HEAL path re-writing a trade already on disk) rewrites nothing.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { unchanged } = require('../day-record-diff');

const rows = [{ t: 1, x: 2, size: 1, pnl: -36, g: 'B', flags: [] }];
test('every store identical -> unchanged', () => {
  assert.equal(unchanged([[JSON.stringify({ '2026-11-18': rows }), { '2026-11-18': rows }], [JSON.stringify([{ date: '2026-11-18', pnl: -36 }]), [{ date: '2026-11-18', pnl: -36 }]]]), true);
});
test('any difference -> changed (a new row, a new figure, a trimmed day, a new key)', () => {
  const before = JSON.stringify({ '2026-11-18': rows });
  assert.equal(unchanged([[before, { '2026-11-18': rows.concat([{ t: 3, x: 4, size: 1, pnl: 5 }]) }]]), false);
  assert.equal(unchanged([[before, { '2026-11-18': [{ ...rows[0], pnl: -36.36 }] }]]), false);
  assert.equal(unchanged([[before, {}]]), false);
  assert.equal(unchanged([[before, { '2026-11-18': rows, '2026-11-19': [] }]]), false);
  assert.equal(unchanged([[before, { '2026-11-18': rows }], ['{}', { a: 1 }]]), false); // one store of three changed
});
test('nothing to compare, or a store that was never read -> changed (write as before)', () => {
  assert.equal(unchanged([]), false);
  assert.equal(unchanged([[undefined, {}]]), false);
});
test('wiring: the three day stores are saved only when changed, and an unchanged write ticks no pattern memory', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n'); // CRLF checkouts (autocrlf)
  assert.match(s, /const recordUnchanged = dayRecordDiff\.unchanged\(\[\[dtBefore, dtStore\], \[histBefore, hist\.slice\(-60\)\], \[ledgerBefore, ledger\]\]\);\n    if \(!recordUnchanged\) \{\n      dataSave\('day_trades__' \+ slot, dtStore\);/);
  assert.match(s, /if \(recordUnchanged\) return 'unchanged';[^\n]*\n    try \{ patternMemoryTick\(\); \}/);
  assert.match(s, /if \(res !== 'written' && res !== 'unchanged'\) console\.warn\('\[day-record\] SELF-HEAL could not write a trade: '/);
  assert.match(s, /if \(filledAny\) try \{ patternMemoryTick\(\); \}/);
});
