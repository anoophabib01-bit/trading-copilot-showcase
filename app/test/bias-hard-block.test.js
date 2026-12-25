'use strict';
// ── Tests for bias-hard-block.js ─────────────────────────────────────────────

const assert = require('node:assert');
const { check } = require('../bias-hard-block');

// ── Bullish bias ──────────────────────────────────────────────────────────────

{
  const r = check('BULLISH', 'SELL');
  assert.strictEqual(r.blocked, true);
  assert.strictEqual(r.bias, 'BULLISH');
  assert.strictEqual(r.orderSide, 'SHORT');
  assert(r.reason.includes('cannot go SHORT'));
  console.log('PASS: bullish bias blocks SHORT');
}

// ── Bearish bias ──────────────────────────────────────────────────────────────

{
  const r = check('BEARISH', 'BUY');
  assert.strictEqual(r.blocked, true);
  assert.strictEqual(r.bias, 'BEARISH');
  assert(r.reason.includes('cannot go LONG'));
  console.log('PASS: bearish bias blocks LONG');
}

// ── Neutral bias ──────────────────────────────────────────────────────────────

{
  const r = check('NEUTRAL', 'SELL');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: neutral bias allows both sides');
}

{
  const r = check('NEUTRAL', 'BUY');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: neutral bias allows LONG');
}

// ── Matching bias ─────────────────────────────────────────────────────────────

{
  const r = check('BULLISH', 'BUY');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: bullish allows LONG');
}

{
  const r = check('BEARISH', 'SELL');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: bearish allows SHORT');
}

// ── No bias ───────────────────────────────────────────────────────────────────

{
  const r = check(null, 'BUY');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: null bias = no block');
}

{
  const r = check('', 'SELL');
  assert.strictEqual(r.blocked, false);
  console.log('PASS: empty bias = no block');
}

// ── Case insensitivity ────────────────────────────────────────────────────────

{
  const r = check('bullish', 'sell');
  assert.strictEqual(r.blocked, true);
  console.log('PASS: lowercase bias/side blocked');
}

// ── Aliases ───────────────────────────────────────────────────────────────────

{
  const r = check('LONG', 'SELL');
  assert.strictEqual(r.blocked, true, 'LONG bias blocks SHORT');
  console.log('PASS: LONG alias blocks SHORT');
}

{
  const r = check('UP', 'SELL');
  assert.strictEqual(r.blocked, true, 'UP bias blocks SHORT');
  console.log('PASS: UP alias blocks SHORT');
}

console.log('\nAll bias-hard-block tests passed.');
