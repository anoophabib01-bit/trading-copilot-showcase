'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const { checkRateLimit, reset } = require('../rate-limiter.js');

describe('rate-limiter', () => {

  function fresh() { reset(); }

  it('allows first request', () => {
    fresh();
    const r = checkRateLimit('conn-1', '127.0.0.1');
    assert.strictEqual(r.allowed, true);
    assert.ok(r.remaining > 0);
  });

  it('allows up to burst limit per connector', () => {
    fresh();
    for (let i = 0; i < 10; i++) {
      const r = checkRateLimit('conn-1', '127.0.0.1');
      assert.strictEqual(r.allowed, true, 'request ' + (i+1) + ' should be allowed');
    }
  });

  it('blocks request beyond burst limit (connector_burst)', () => {
    fresh();
    for (let i = 0; i < 10; i++) checkRateLimit('conn-1', '127.0.0.1');
    const r = checkRateLimit('conn-1', '127.0.0.1');
    assert.strictEqual(r.allowed, false);
    assert.ok(r.retryAfter > 0);
    assert.strictEqual(r.limitType, 'connector_burst');
  });

  it('different connectors have independent limits', () => {
    fresh();
    for (let i = 0; i < 10; i++) checkRateLimit('conn-1', '127.0.0.1');
    const r = checkRateLimit('conn-2', '127.0.0.1');
    assert.strictEqual(r.allowed, true, 'conn-2 is independent');
  });

  it('null connectorId still enforces IP limit', () => {
    fresh();
    for (let i = 0; i < 100; i++) {
      const r = checkRateLimit(null, '10.0.0.1');
      assert.strictEqual(r.allowed, true, 'request ' + (i+1));
    }
    const r = checkRateLimit(null, '10.0.0.1');
    assert.strictEqual(r.allowed, false);
    assert.strictEqual(r.limitType, 'ip_rate');
  });

  it('different IPs have independent limits', () => {
    fresh();
    for (let i = 0; i < 100; i++) checkRateLimit(null, '10.0.0.1');
    const r = checkRateLimit(null, '10.0.0.2');
    assert.strictEqual(r.allowed, true);
  });

  it('reset clears all counters', () => {
    fresh();
    for (let i = 0; i < 10; i++) checkRateLimit('conn-1', '127.0.0.1');
    reset();
    const r = checkRateLimit('conn-1', '127.0.0.1');
    assert.strictEqual(r.allowed, true);
    assert.strictEqual(r.remaining, 9);
  });

  it('returns retryAfter for burst limit', () => {
    fresh();
    for (let i = 0; i < 10; i++) checkRateLimit('conn-1', '127.0.0.1');
    const r = checkRateLimit('conn-1', '127.0.0.1');
    assert.ok(r.retryAfter >= 0);
    assert.strictEqual(typeof r.retryAfter, 'number');
  });

  it('remaining decreases with each request', () => {
    fresh();
    const r1 = checkRateLimit('conn-1', '127.0.0.1');
    const r2 = checkRateLimit('conn-1', '127.0.0.1');
    assert.ok(r2.remaining < r1.remaining);
  });
});
