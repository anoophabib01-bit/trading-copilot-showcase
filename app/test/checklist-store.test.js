'use strict';
// The V3 checklist wrote all[date] = entry onto a stored LIST. JSON dropped it,
// so nothing was ever saved and the page still said "saved".
const { test } = require('node:test');
const assert = require('node:assert');
const L = require('../renderer/checklist-logic');

const stored = [{ date: '2026-10-27', tier: 'SKIPPED', done: false }, { date: '2026-10-28', tier: 'GO', done: true, completedAtMs: 1793098546437 }];
const roundTrip = (x) => JSON.parse(JSON.stringify(x));

test('a saved day survives being written to disk', () => {
  const out = roundTrip(L.ckMerge(stored, '2026-11-02', { d: { risk: true }, b: { pb: 'A' }, doneAt: 'x' }));
  assert.strictEqual(L.ckByDate(out)['2026-11-02'].b.pb, 'A');
  assert.strictEqual(L.ckDoneOn(out, '2026-11-02'), true);
});

test('the list stays a list, so every other reader keeps working', () => {
  const out = L.ckMerge(stored, '2026-11-02', { d: {} });
  assert.ok(Array.isArray(out));
  assert.strictEqual(out[0].date, '2026-10-27');
  assert.strictEqual(out.find((e) => e.date === '2026-11-02').done, false);
});

test('saving a day twice keeps one row', () => {
  const once = L.ckMerge(stored, '2026-11-02', { d: {} });
  assert.strictEqual(L.ckMerge(once, '2026-11-02', { d: {}, doneAt: 'x' }).filter((e) => e.date === '2026-11-02').length, 1);
});

test('reset removes the day and nothing else', () => {
  const out = L.ckMerge(L.ckMerge(stored, '2026-11-02', { d: {} }), '2026-11-02', null);
  assert.deepStrictEqual(out, stored);
});

test('older rows read as done or skipped', () => {
  const m = L.ckByDate(stored);
  assert.strictEqual(m['2026-10-27'].skipped, true);
  assert.ok(m['2026-10-28'].doneAt);
});

test('a skip is recorded as SKIPPED and does not count as done', () => {
  const out = L.ckMerge(stored, '2026-11-02', { skipped: true });
  assert.strictEqual(out.find((e) => e.date === '2026-11-02').tier, 'SKIPPED');
  assert.strictEqual(L.ckDoneOn(out, '2026-11-02'), false);
});

test('a slot that was stored as an object is converted, not lost', () => {
  const out = L.ckMerge({ '2026-10-30': { doneAt: 'x' } }, '2026-11-02', { d: {} });
  assert.ok(Array.isArray(out));
  assert.strictEqual(L.ckDoneOn(out, '2026-10-30'), true);
});

test('nothing stored yet is safe', () => {
  assert.deepStrictEqual(L.ckByDate(null), {});
  assert.strictEqual(L.ckDoneOn(null, '2026-11-02'), false);
});
