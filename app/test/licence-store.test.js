'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../licence-store');

test('round-trips a record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-'));
  const secret = 'test-secret';
  const record = { plan: 'monthly', expiresAt: 1700000000000, lastValidAt: 1699999999000 };
  store.save(dir, secret, record);
  const got = store.load(dir, secret);
  assert.equal(got.tampered, false);
  assert.deepEqual(got.record, record);
});

test('a tampered cache is detected, not trusted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-'));
  const secret = 'test-secret';
  store.save(dir, secret, { plan: 'monthly', expiresAt: 1700000000000 });
  const fp = path.join(dir, store.CACHE_FILE);
  const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
  parsed.v.expiresAt = 9999999999999; // tamper: push expiry far into the future
  fs.writeFileSync(fp, JSON.stringify(parsed), 'utf8');
  const got = store.load(dir, secret);
  assert.equal(got.tampered, true);
  assert.equal(got.record, null);
});

test('a missing cache is absent, not tampered', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-'));
  const got = store.load(dir, 'any');
  assert.equal(got.tampered, false);
  assert.equal(got.record, null);
});
