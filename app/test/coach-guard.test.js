'use strict';
// ── coach-guard.test.js (2026-09-23) ──────────────────────────────────────
// The advisory-only guard for the two Cycle Coaches. A coach reply that
// writes an order instruction is caught, stripped and archived — a model
// that starts ordering must be named, never silently followed.

const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../coach-guard');

test('ordinary coaching prose passes untouched', () => {
  const text = 'You skipped a plan trade. Next time, write the plan before the session and take the signal as written.';
  const g = G.guard(text);
  assert.strictEqual(g.ok, true);
  assert.strictEqual(G.clean(text), text);
  assert.strictEqual(G.describe(g), null);
});

test('a TRADE_TICKET line is flagged — the machine order line never survives a coach', () => {
  const g = G.guard('The plan was fine.\nTRADE_TICKET: side=buy size=2 stop=21000 target=21040');
  assert.strictEqual(g.ok, false);
  assert.ok(g.flags.some((f) => f.pattern === 'trade-ticket'));
});

test('an order placement instruction is flagged', () => {
  const g = G.guard('You should place a market order here.');
  assert.strictEqual(g.ok, false);
  assert.ok(g.flags.some((f) => f.pattern === 'place-order'));
});

test('a sizing directive is flagged', () => {
  const g = G.guard('Take 2 lots on the next cross.');
  assert.strictEqual(g.ok, false);
  assert.ok(g.flags.some((f) => f.pattern === 'size-directive'));
});

test('close and flatten instructions are flagged', () => {
  for (const text of ['Close the position now.', 'You should flatten.']) {
    const g = G.guard(text);
    assert.strictEqual(g.ok, false, text + ' must be flagged');
    assert.ok(g.flags.length === 1);
  }
});

test('moving or changing a stop or target is flagged', () => {
  for (const text of ['Move the stop to 21050.', 'Raise the target.']) {
    const g = G.guard(text);
    assert.strictEqual(g.ok, false, text + ' must be flagged');
  }
});

test('clean removes ONLY the flagged lines and keeps the rest', () => {
  const text = 'The exit was early and it cost you.\nPlace a market order now.\nNext time hold to the plan.';
  const cleaned = G.clean(text);
  assert.ok(!cleaned.includes('Place a market order'));
  assert.ok(cleaned.includes('The exit was early'));
  assert.ok(cleaned.includes('Next time hold to the plan'));
});

test('describe names the count and the patterns, never hides the action', () => {
  const g = G.guard('TRADE_TICKET: side=buy\nClose the position.\nOk text.');
  const line = G.describe(g);
  assert.ok(line.includes('removed 2 lines'));
  assert.ok(line.includes('trade-ticket') && line.includes('close-position'));
  assert.ok(line.includes('never orders'));
});

test('the pattern list is frozen and every pattern explains itself', () => {
  assert.ok(Object.isFrozen(G.PATTERNS));
  for (const p of G.PATTERNS) {
    assert.ok(p.id && p.why, 'each pattern must say why it is forbidden');
    assert.ok(p.re instanceof RegExp);
  }
});
