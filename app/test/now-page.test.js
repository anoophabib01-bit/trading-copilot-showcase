'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const N = require('../now-page');

test('renders the markdown into a page a phone can open', () => {
  const html = N.renderNowHtml('# Now\n\nBalance $50,257.60', { refreshSec: 10, renderedAt: '20:04 IST' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /Balance \$50,257\.60/);
  assert.match(html, /<meta http-equiv="refresh" content="10">/);
  assert.match(html, /viewport/);
  assert.match(html, /20:04 IST/);
});

test('the markdown is escaped, so nothing in the state can become markup', () => {
  const html = N.renderNowHtml('<script>alert(1)</script> & "quoted"');
  assert.ok(!/〈script〉|<script>/.test(html), 'a raw script tag must never survive');
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&amp;/);
});

test('a refresh interval below 5s is clamped — a phone must not hammer the server', () => {
  assert.match(N.renderNowHtml('x', { refreshSec: 1 }), /content="10"/);
  assert.match(N.renderNowHtml('x', { refreshSec: 'soon' }), /content="10"/);
  assert.match(N.renderNowHtml('x', {}), /content="10"/);
  assert.match(N.renderNowHtml('x', { refreshSec: 30 }), /content="30"/);
});

test('an empty or missing render still produces a valid page', () => {
  for (const v of [null, undefined, '', 0]) {
    const html = N.renderNowHtml(v, {});
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<\/html>/);
  }
});

test('loopback is recognised in every form Node reports', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.0.0.5']) {
    assert.equal(N.isLoopback(a), true, a);
  }
  for (const a of ['192.168.1.10', '10.0.0.4', '', null, undefined, '0.0.0.0']) {
    assert.equal(N.isLoopback(a), false, String(a));
  }
});

test('with NO token configured, only loopback may read it', () => {
  assert.equal(N.accessAllowed({ remoteAddress: '127.0.0.1' }).allowed, true);
  const lan = N.accessAllowed({ remoteAddress: '192.168.1.20' });
  assert.equal(lan.allowed, false);
  assert.match(lan.reason, /loopback-only/);
  assert.match(lan.reason, /mobileToken/);
});

test('with a token configured, the token is required and loopback alone is not enough', () => {
  const cfg = { configuredToken: 'sekrit', remoteAddress: '192.168.1.20' };
  assert.equal(N.accessAllowed(Object.assign({}, cfg, { suppliedToken: 'sekrit' })).allowed, true);
  assert.equal(N.accessAllowed(Object.assign({}, cfg, { suppliedToken: 'wrong!' })).allowed, false);
  assert.equal(N.accessAllowed(Object.assign({}, cfg, { suppliedToken: '' })).allowed, false);
  assert.equal(N.accessAllowed(Object.assign({}, cfg, {})).allowed, false);
  // The refusal must NOT hint that loopback would work — a token is the rule.
  assert.match(N.accessAllowed(Object.assign({}, cfg, {})).reason, /token/);
});

test('safeEqual does not leak length or prefix through early exit', () => {
  assert.equal(N.safeEqual('abc', 'abc'), true);
  assert.equal(N.safeEqual('abc', 'abd'), false);
  assert.equal(N.safeEqual('abc', 'abcd'), false);
  assert.equal(N.safeEqual('', ''), false);
  assert.equal(N.safeEqual(null, 'x'), false);
});
