'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../instrument-coverage');

const row = (o) => Object.assign({ ts: '2026-09-21T08:00:00.000Z', valid: true }, o);

test('two symbols with identical fire counts are told apart by what they can DO', () => {
  const s = C.summarise([
    row({ symbol: 'MNQ', event: 'sfp-raid', playbook: 'B', setupId: 'B:1' }),
    row({ symbol: 'GC', event: 'po3-phase-change', playbook: 'PO3', setupId: 'P:1' }),
  ], {});
  const mnq = s.symbols.find((x) => x.symbol === 'MNQ');
  const gc = s.symbols.find((x) => x.symbol === 'GC');
  assert.equal(mnq.armableSetups, 1);
  assert.equal(gc.armableSetups, 0);
  assert.equal(gc.untradeable, 1);
});

test('a PO3-only symbol is never counted as tradeable', () => {
  const s = C.summarise([row({ symbol: 'MGC', event: 'po3-phase-change', playbook: 'PO3' })], {});
  assert.equal(s.totals.tradeableSymbols, 0);
  assert.equal(s.symbols[0].untradeable, 1);
});

test('FVG-ONLY is watched-only — it is not in the registry at all', () => {
  const s = C.summarise([row({ symbol: 'MNQ', event: 'fvg-fire', playbook: 'FVG-ONLY', setupId: 'F:1' })], {});
  assert.equal(s.symbols[0].untradeable, 1);
  assert.equal(s.totals.tradeableSymbols, 0);
});

test('an INVALID setup does not count as armable', () => {
  const s = C.summarise([
    row({ symbol: 'MNQ', event: 'engulf-alert', playbook: 'A', setupId: 'A:1', valid: false }),
    row({ symbol: 'MNQ', event: 'engulf-fire', playbook: 'A', setupId: 'A:2', valid: true }),
  ], {});
  assert.equal(s.symbols[0].setupEvents, 2);
  assert.equal(s.symbols[0].armableSetups, 1);
});

test('a setup with no id is not counted — it can never join to an outcome', () => {
  const s = C.summarise([row({ symbol: 'MNQ', event: 'sfp-raid', playbook: 'B' })], {});
  assert.equal(s.symbols[0].setupEvents, 1);
  assert.equal(s.symbols[0].armableSetups, 0);
});

test('the same setup polled repeatedly counts once', () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push(row({ symbol: 'MNQ', event: 'sfp-raid', playbook: 'B', setupId: 'B:same' }));
  const s = C.summarise(rows, {});
  assert.equal(s.symbols[0].rows, 20);
  assert.equal(s.symbols[0].armableSetups, 1, 'repeated polling is one setup, not twenty');
});

test('confirmations and rejections are counted separately from setups', () => {
  const s = C.summarise([
    row({ symbol: 'MNQ', event: 'playbook-b-confirm', playbook: 'B' }),
    row({ symbol: 'MNQ', event: 'htf-reject', playbook: 'B' }),
    row({ symbol: 'MNQ', event: 'playbook-c-reject', playbook: 'C' }),
  ], {});
  assert.equal(s.symbols[0].confirmed, 1);
  assert.equal(s.symbols[0].rejected, 2);
  assert.equal(s.symbols[0].setupEvents, 0);
});

test('symbols are ordered by how much they are actually covered', () => {
  const rows = [row({ symbol: 'MGC', event: 'sfp-raid', playbook: 'B', setupId: 'x' })];
  for (let i = 0; i < 5; i++) rows.push(row({ symbol: 'MNQ', event: 'sfp-raid', playbook: 'B', setupId: 'm' + i }));
  assert.equal(C.summarise(rows, {}).symbols[0].symbol, 'MNQ');
});

test('the symbol list is capped and says how many it dropped', () => {
  const rows = [];
  for (const sym of ['A1', 'B2', 'C3', 'D4', 'E5']) rows.push(row({ symbol: sym, event: 'sfp-raid', playbook: 'B', setupId: sym }));
  const s = C.summarise(rows, { maxSymbols: 2 });
  assert.equal(s.symbols.length, 2);
  assert.equal(s.truncated, 3);
});

test('junk input cannot throw', () => {
  for (const v of [null, undefined, [], [null], [{}], 'x', 7, [{ symbol: 1, event: 2 }]]) {
    const s = C.summarise(v, {});
    assert.ok(Array.isArray(s.symbols));
    assert.equal(typeof C.describe(s), 'string');
  }
  assert.match(C.describe(C.summarise([], {})), /no signals/);
});

test('describe never prints a percentage or claims an order was placed', () => {
  const s = C.summarise([
    row({ symbol: 'MNQ', event: 'sfp-raid', playbook: 'B', setupId: 'B:1' }),
    row({ symbol: 'MGC', event: 'po3-phase-change', playbook: 'PO3' }),
  ], {});
  const text = C.describe(s);
  assert.ok(!/%/.test(text), text);
  assert.ok(!/placed|filled|order sent/i.test(text), text);
});