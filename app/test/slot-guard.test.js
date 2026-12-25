'use strict';
// ── slot-guard.test.js (2026-09-23) ────────────────────────────────────────
// The cross-slot contamination that put s1's six days into s3's folder is the
// failure these tests pin shut: a slot may never hold a trading day older than
// its first recorded day. The first write pins the floor; a later write that
// reaches back further is refused.

const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../slot-guard');

test('earliestDay reads an object keyed by date', () => {
  assert.strictEqual(G.earliestDay({ '2026-09-21': [], '2026-09-22': [] }), '2026-09-21');
});

test('earliestDay reads an array of {date} rows', () => {
  assert.strictEqual(G.earliestDay([{ date: '2026-09-22' }, { date: '2026-09-21' }]), '2026-09-21');
});

test('earliestDay ignores non-date keys', () => {
  assert.strictEqual(G.earliestDay({ '_comment': 'x', '2026-09-21': [] }), '2026-09-21');
});

test('earliestDay is null on empty or malformed payloads', () => {
  assert.strictEqual(G.earliestDay({}), null);
  assert.strictEqual(G.earliestDay(null), null);
  assert.strictEqual(G.earliestDay([]), null);
});

test('the first write with days PINS the floor to its earliest day', () => {
  const v = G.guardWrite({ meta: {}, payload: { '2026-09-21': [], '2026-09-22': [] } });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.pin.startedAt, '2026-09-21', 'the floor is the earliest day the write carried');
});

test('an empty first write pins nothing', () => {
  const v = G.guardWrite({ meta: {}, payload: {} });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.pin, undefined);
});

test('a write REACHING BACK past the floor is refused', () => {
  // s3 started 2026-09-21; s1's six days run 2026-08-31..09-18. This is the
  // exact contamination, and it must be refused.
  const v = G.guardWrite({ meta: { startedAt: '2026-09-21' }, payload: { '2026-08-31': [], '2026-09-22': [] } });
  assert.strictEqual(v.ok, false);
  assert.match(v.reason, /2026-08-31/);
  assert.match(v.reason, /2026-09-21/);
});

test('a write at or after the floor passes', () => {
  assert.strictEqual(G.guardWrite({ meta: { startedAt: '2026-09-21' }, payload: { '2026-09-21': [], '2026-09-22': [] } }).ok, true);
});

test('an empty write into an established slot passes (a wipe is legitimate)', () => {
  assert.strictEqual(G.guardWrite({ meta: { startedAt: '2026-09-21' }, payload: {} }).ok, true);
});

test('a legacy slot with no startedAt is unguarded on first write, then pinned', () => {
  const v = G.guardWrite({ meta: { name: 'x' }, payload: { '2026-09-21': [] } });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.pin.startedAt, '2026-09-21');
  assert.strictEqual(v.pin.name, 'x', 'the pin must preserve the other meta fields');
});

test('the floor is exact-string comparable, so a shorter prefix is NOT treated as older', () => {
  // '2026-09-2' would sort before '2026-09-21'; ensure only real dates count.
  assert.strictEqual(G.earliestDay({ '2026-09-2': [] }), null, 'malformed date key is ignored, not mis-sorted');
});
