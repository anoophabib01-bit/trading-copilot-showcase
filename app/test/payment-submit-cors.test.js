'use strict';
// D6: payment-submit CORS must be an origin allowlist, not a wildcard (plan D6).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'functions', 'payment-submit', 'index.ts'), 'utf8');

test('payment-submit CORS is an origin allowlist, not a wildcard', () => {
  assert.ok(!/Access-Control-Allow-Origin['": ]*\*/.test(SRC), 'the * wildcard must be gone');
  for (const o of ['https://www.payoutpartner.co', 'https://payoutpartner.co', 'http://127.0.0.1:7610']) {
    assert.ok(SRC.includes(o), 'missing allowed origin ' + o);
  }
  assert.ok(SRC.includes('Origin not allowed'), 'a foreign origin must be refused');
});

// 2026-11-14 security audit: the Origin check stops browsers, not scripts (any client can send any Origin), and there
// was no rate limit, so a script could add unlimited payment_requests rows and an admin alert email for each.
test('payment-submit is rate limited per IP before it writes a row or sends the alert', () => {
  assert.ok(SRC.includes("from('payment_submit_attempts')"), 'attempts are counted in payment_submit_attempts');
  assert.ok(SRC.includes("cf-connecting-ip"), 'the IP comes from cf-connecting-ip (set by Cloudflare, not forgeable)');
  assert.match(SRC, /status: 429/, 'over the limit answers 429');
  const limit = SRC.indexOf('tooMany(');
  const call = SRC.indexOf('await tooMany(');
  assert.ok(limit > -1 && call > -1, 'tooMany() is defined and awaited');
  assert.ok(call < SRC.indexOf(".from('payment_requests')"), 'the limit runs before the insert');
  assert.ok(call < SRC.indexOf('notifyAdmin({'), 'the limit runs before the alert email');
});
