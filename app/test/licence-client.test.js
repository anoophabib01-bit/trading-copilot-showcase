'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { resolveState, verifyEd25519 } = require('../licence-client');

const NOW = 1700000000000;
const DAY = 24 * 60 * 60 * 1000;

test('resolveState reads a valid cached record as active', () => {
  const r = { tampered: false, record: { plan: 'monthly', expiresAt: NOW + DAY, lastValidAt: NOW } };
  assert.equal(resolveState(r, NOW, {}).state, 'active');
});

test('resolveState honours the 3-day offline grace', () => {
  const r = { tampered: false, record: { plan: 'monthly', expiresAt: NOW - DAY, lastValidAt: NOW - DAY } };
  assert.equal(resolveState(r, NOW, {}).state, 'grace');
  const stale = { tampered: false, record: { plan: 'monthly', expiresAt: NOW - 10 * DAY, lastValidAt: NOW - 10 * DAY } };
  assert.equal(resolveState(stale, NOW, {}).state, 'expired');
});

test('resolveState never downgrades while a position is open', () => {
  const stale = { tampered: false, record: { plan: 'monthly', expiresAt: NOW - 10 * DAY, lastValidAt: NOW - 10 * DAY } };
  assert.equal(resolveState(stale, NOW, { positionOpen: true }).state, 'grace');
  assert.equal(resolveState(stale, NOW, { positionOpen: true }).deferred, true);
});

test('a tampered cache reads as no licence', () => {
  assert.equal(resolveState({ tampered: true, record: null }, NOW, {}).state, 'none');
});

test('Ed25519 verify accepts a valid signature and rejects a tampered payload', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pubB64 = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('base64');
  const payload = { keyHash: 'abc', installId: 'def', plan: 'monthly', issuedAt: 123 };
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const sigB64 = Buffer.from(await crypto.subtle.sign('Ed25519', kp.privateKey, data)).toString('base64');
  assert.equal(await verifyEd25519(payload, sigB64, pubB64), true);
  assert.equal(await verifyEd25519({ ...payload, plan: 'lifetime' }, sigB64, pubB64), false);
});
