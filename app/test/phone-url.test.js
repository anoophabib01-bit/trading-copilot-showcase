'use strict';
// ── phone-url.test.js (2026-09-22) ────────────────────────────────────────
// The whole value of this script is telling him WHICH address to type. Printing
// a virtual adapter's address as if a phone could reach it would waste his time
// at exactly the moment he is trying to check the account from his pocket, so
// the classification is pinned, including its boundaries.

const test = require('node:test');
const assert = require('node:assert');
const P = require('../scripts/phone-url');

test('a Tailscale address is recognised and ranked first', () => {
  const d = P.describeAddress({ name: 'Tailscale', address: '100.64.16.33' });
  assert.equal(d.scope, 'tailscale');
  assert.equal(d.rank, 0);
  assert.match(d.reach, /anywhere/);
});

test('the Tailscale range boundaries are exact', () => {
  // 100.64.0.0/10 — so 100.63.x is outside it and 100.128.x is past the end.
  assert.equal(P.describeAddress({ name: 'x', address: '100.64.0.1' }).scope, 'tailscale');
  assert.equal(P.describeAddress({ name: 'x', address: '100.127.255.254' }).scope, 'tailscale');
  assert.notEqual(P.describeAddress({ name: 'x', address: '100.63.0.1' }).scope, 'tailscale');
  assert.notEqual(P.describeAddress({ name: 'x', address: '100.128.0.1' }).scope, 'tailscale');
});

test('home network addresses are marked same-network-only', () => {
  assert.equal(P.describeAddress({ name: 'Ethernet', address: '192.168.1.3' }).scope, 'lan');
  assert.equal(P.describeAddress({ name: 'eth0', address: '10.0.0.5' }).scope, 'lan');
  assert.equal(P.describeAddress({ name: 'eth0', address: '172.16.4.4' }).scope, 'lan');
});

test('172.32 is NOT private and is not claimed as a LAN address', () => {
  // The private block ends at 172.31; calling 172.32 a LAN address would send
  // him to an address no phone is on.
  assert.notEqual(P.describeAddress({ name: 'eth0', address: '172.32.0.1' }).scope, 'lan');
});

test('virtual adapters are named as unreachable by a phone', () => {
  for (const name of ['vEthernet (Default Switch)', 'vEthernet (WSL (Hyper-V firewall))']) {
    const d = P.describeAddress({ name, address: '192.168.224.1' });
    assert.equal(d.scope, 'virtual', name);
    assert.match(d.reach, /cannot reach/);
  }
});

test('a malformed address is never claimed as a usable LAN address', () => {
  for (const bad of ['', 'not-an-ip', '1.2.3', '999.1.1.1', null, undefined]) {
    const d = P.describeAddress({ name: 'eth0', address: bad });
    assert.notEqual(d.scope, 'tailscale');
    assert.notEqual(d.scope, 'lan');
  }
  assert.doesNotThrow(() => P.describeAddress(null));
});

test('URLs are ordered most-useful-first', () => {
  const urls = P.buildUrls([
    { name: 'vEthernet (WSL)', address: '172.24.32.1' },
    { name: 'Ethernet', address: '192.168.1.3' },
    { name: 'Tailscale', address: '100.64.16.33' },
  ], 7433, 'abc');
  assert.equal(urls[0].address, '100.64.16.33');
  assert.equal(urls[1].address, '192.168.1.3');
  assert.equal(urls[urls.length - 1].scope, 'virtual');
});

test('the token is appended and URL-encoded', () => {
  const urls = P.buildUrls([{ name: 'x', address: '10.0.0.1' }], 7433, 'a b&c');
  assert.equal(urls[0].url, 'http://10.0.0.1:7433/now?t=a%20b%26c');
});

test('with no token the URL carries no query string at all', () => {
  const urls = P.buildUrls([{ name: 'x', address: '10.0.0.1' }], 7433, '');
  assert.equal(urls[0].url, 'http://10.0.0.1:7433/now');
  assert.ok(!urls[0].url.includes('?'));
});

test('the port falls back rather than producing malformed URLs', () => {
  for (const bad of [0, -1, NaN, 'x', null]) {
    const urls = P.buildUrls([{ name: 'x', address: '10.0.0.1' }], bad, '');
    assert.equal(urls[0].url, 'http://10.0.0.1:' + P.PORT + '/now');
  }
});

test('internal and non-IPv4 interfaces are excluded', () => {
  const addrs = P.lanAddresses({
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    eth: [{ family: 'IPv4', address: '192.168.1.3', internal: false },
          { family: 'IPv6', address: 'fe80::1', internal: false }],
  });
  assert.equal(addrs.length, 1);
  assert.equal(addrs[0].address, '192.168.1.3');
});

test('a generated token is long enough to be worth having', () => {
  const t = P.newToken();
  assert.match(t, /^[0-9a-f]{32}$/);
  assert.notEqual(P.newToken(), P.newToken());
});
