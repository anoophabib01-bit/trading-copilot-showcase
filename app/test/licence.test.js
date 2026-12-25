'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { evaluate, effectiveState, STATES } = require('../licence');

const NOW = 1700000000000;
const DAY = 24 * 60 * 60 * 1000;

test('states list is the canonical six', () => {
  assert.deepEqual(STATES, ['none', 'active', 'grace', 'expired', 'invalid', 'device_limit']);
});

test('no record -> none', () => assert.equal(evaluate(null, NOW).state, 'none'));

test('revoked -> invalid', () => assert.equal(evaluate({ revoked: true, expiresAt: null }, NOW).state, 'invalid'));

test('device limit -> device_limit', () => assert.equal(evaluate({ deviceOk: false, expiresAt: null }, NOW).state, 'device_limit'));

test('lifetime (null expiry) -> active', () => assert.equal(evaluate({ expiresAt: null }, NOW).state, 'active'));

test('unexpired -> active', () => assert.equal(evaluate({ expiresAt: NOW + DAY }, NOW).state, 'active'));

test('expired with recent valid response -> grace', () =>
  assert.equal(evaluate({ expiresAt: NOW - DAY, lastValidAt: NOW - DAY }, NOW).state, 'grace'));

test('expired with stale valid response -> expired', () =>
  assert.equal(evaluate({ expiresAt: NOW - 10 * DAY, lastValidAt: NOW - 10 * DAY }, NOW).state, 'expired'));

test('clock moved backward: expiry appears in the future again -> active', () =>
  assert.equal(evaluate({ expiresAt: NOW + DAY, lastValidAt: NOW - 10 * DAY }, NOW).state, 'active'));

test('tampered record with no lastValidAt fails closed to expired', () =>
  assert.equal(evaluate({ expiresAt: NOW - DAY }, NOW).state, 'expired'));

test('expiry is deferred while a position is open, applied at next flat', () => {
  const r = { expiresAt: NOW - 10 * DAY, lastValidAt: NOW - 10 * DAY };
  const open = effectiveState(r, NOW, { positionOpen: true });
  assert.equal(open.state, 'grace');
  assert.equal(open.deferred, true);
  assert.equal(effectiveState(r, NOW, { positionOpen: false }).state, 'expired');
});

test('grace window is configurable', () => {
  const r = { expiresAt: NOW - DAY, lastValidAt: NOW - 2 * DAY };
  assert.equal(evaluate(r, NOW, { graceMs: DAY }).state, 'expired');   // 2 days > 1-day grace
  assert.equal(evaluate(r, NOW, { graceMs: 3 * DAY }).state, 'grace'); // 2 days <= 3-day grace
});
