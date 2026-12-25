'use strict';
// ── mcp-quote.test.js (2026-09-22) ────────────────────────────────────────
// The bug this replaces made the app's only order-opening path refuse every
// order, silently, because it read a raw MCP envelope as if it were a payload.

const test = require('node:test');
const assert = require('node:assert');
const Q = require('../mcp-quote');

const envelope = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

test('the RAW envelope is unwrapped — this is the bug', () => {
  const res = envelope({ success: true, last: 30780, close: 30780 });
  assert.equal(Q.quoteFromToolResult(res).last, 30780);
  assert.equal(Q.lastPriceFromToolResult(res), 30780);
});

test('reading the envelope as if it were the payload yields nothing', () => {
  // Exactly what handleTradeConfirm did: `q.lastPrice` on the envelope.
  const res = envelope({ success: true, last: 30780 });
  assert.equal(res.lastPrice, undefined);
  assert.equal(res.last, undefined);
});

test('the field is `last`, not `lastPrice` — both are accepted', () => {
  assert.equal(Q.lastPriceFromToolResult(envelope({ last: 30780 })), 30780);
  assert.equal(Q.lastPriceFromToolResult(envelope({ lastPrice: 30780 })), 30780);
  assert.equal(Q.lastPriceFromToolResult(envelope({ close: 30780 })), 30780);
});

test('a payload with no price returns null, NEVER 0', () => {
  // 0 would satisfy `0 <= stopPrice` and read as a hit stop on every poll.
  assert.equal(Q.lastPriceFromToolResult(envelope({ success: false })), null);
  assert.equal(Q.lastPriceFromToolResult(envelope({ last: 0 })), null);
  assert.equal(Q.lastPriceFromToolResult(envelope({ last: -5 })), null);
  assert.equal(Q.lastPriceFromToolResult(envelope({ last: 'x' })), null);
  assert.equal(Q.lastPriceFromToolResult(envelope({ last: null })), null);
});

test('a malformed or empty result returns null rather than throwing', () => {
  for (const bad of [null, undefined, {}, { content: [] }, { content: [{ text: 'not json' }] }, 'nope', 42]) {
    assert.equal(Q.lastPriceFromToolResult(bad), null, String(bad));
  }
});

test('an already-unwrapped payload is accepted too', () => {
  assert.equal(Q.lastPriceFromToolResult({ last: 30780 }), 30780);
  assert.equal(Q.lastPriceFromToolResult({ success: true, last: 1 }), 1);
});

test('a real quote_get envelope shape works end to end', () => {
  const real = envelope({ success: true, symbol: 'CME_MINI:MNQ1!', open: 30784.5, high: 30786.75, low: 30778.5, close: 30780, last: 30780, volume: 621 });
  assert.equal(Q.lastPriceFromToolResult(real), 30780);
});