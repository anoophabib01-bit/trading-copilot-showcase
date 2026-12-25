'use strict';
/* ── confirm-expiry.test.js (2026-10-28) ───────────────────────────────────
 * Item 3 (Odds/Risk/Sizing). Pins the confirm-card expiry: 60s age cap and the
 * price-move-away cap. Offline, no clock/network.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const C = require('../confirm-expiry');

const T0 = 1_700_000_000_000;

test('a fresh confirm within 60s and price is valid', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 30_000, currentPrice: 21001, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, true);
  assert.equal(r.reason, null);
});

test('older than 60s expires', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 61_000, currentPrice: 21000, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, false);
  assert.match(r.reason, /expired/);
});

test('exactly 60s is still valid (not > cap)', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 60000, currentPrice: 21000, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, true);
});

test('price moved away expires', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 1000, currentPrice: 21010, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, false);
  assert.match(r.reason, /price moved away/);
});

test('price move within the threshold is still valid', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 1000, currentPrice: 21005, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, true);
});

test('age is checked before price move (expired wins)', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 99999, currentPrice: 21999, maxAgeMs: 60000, maxMovePoints: 5 });
  assert.equal(r.valid, false);
  assert.match(r.reason, /expired/);
});

test('maxMovePoints null skips the price check', () => {
  const r = C.confirmStillValid({ proposedAtMs: T0, proposedPrice: 21000, nowMs: T0 + 1000, currentPrice: 29999, maxAgeMs: 60000, maxMovePoints: null });
  assert.equal(r.valid, true);
});

test('missing proposed/now time cannot assess → invalid', () => {
  const r = C.confirmStillValid({ proposedPrice: 21000, currentPrice: 21000 });
  assert.equal(r.valid, false);
  assert.match(r.reason, /cannot assess/);
});

test('isTooOld and movedTooFar helpers', () => {
  assert.equal(C.isTooOld(T0, T0 + 61000, 60000), true);
  assert.equal(C.isTooOld(T0, T0 + 59000, 60000), false);
  assert.equal(C.isTooOld(null, T0, 60000), null);
  assert.equal(C.movedTooFar(21000, 21010, 5), true);
  assert.equal(C.movedTooFar(21000, 21005, 5), false);
  assert.equal(C.movedTooFar(null, 21000, 5), null);
});
