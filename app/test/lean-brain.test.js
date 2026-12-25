'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lb = require('../lean-brain');

test('the short persona forbids naming the card and requires the broker warning (2026-11-03 comparison)', () => {
  assert.match(lb.LEAN_PERSONA, /never mention "the card"/);
  assert.match(lb.LEAN_PERSONA, /app and the broker DISAGREE, say so in every reply/);
});

test('the short persona keeps the hard line and stays short', () => {
  assert.match(lb.LEAN_PERSONA, /cannot place, change or cancel an order/);
  assert.ok(lb.LEAN_PERSONA.length < 4400, 'persona is ' + lb.LEAN_PERSONA.length + ' chars');
});

test('lean is on only when brainMode is lean', () => {
  assert.equal(lb.leanOn({ brainMode: 'lean' }), true);
  assert.equal(lb.leanOn({ brainMode: 'full' }), false);
  assert.equal(lb.leanOn({}), false);
  assert.equal(lb.leanOn(null), false);
});
