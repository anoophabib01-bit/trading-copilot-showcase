'use strict';
// 2026-11-21, habib22's futures desk at 13:10 IST: no NinjaTrader Connector paired at all, market closed, the desk
// already showing "NINJATRADER NOT CONNECTED" and "Connector has gone quiet", and then "⚠ SIZE GUARD BLIND — the
// positions table is unreadable" popped (X34's 3-minute grace had run out). With the platform known not connected the
// blind alarm is noise. With the platform live and the table unreadable it must still fire.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { feedKnownDown } = require('../oversize-guard.js');

test('feedKnownDown: only a bridge that SAYS it is not connected', () => {
  assert.equal(feedKnownDown({ ready: true, tvConnected: false }), true, 'no Connector / quiet Connector');
  assert.equal(feedKnownDown({ ready: false, tvConnected: false }), true);
  assert.equal(feedKnownDown({ ready: true, tvConnected: true }), false, 'live platform: the blind alarm stays armed');
  assert.equal(feedKnownDown({ ready: true }), false, 'unknown is not "down": never silence the alarm on a guess');
  assert.equal(feedKnownDown(null), false);
  assert.equal(feedKnownDown(undefined), false);
});

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const body = (() => {
  const a = src.indexOf('function noteOversizePositionRead(rows, failReason) {');
  assert.ok(a > 0, 'noteOversizePositionRead found');
  return src.slice(a, src.indexOf('\n}\n', a));
})();

test('server: the gate sits before the alarm threshold and before any broadcast, and restarts the count', () => {
  const gate = body.indexOf('if (oversizeGuard.feedKnownDown(mcpBridge)) {');
  const threshold = body.indexOf('if (oversizeWatch.blindReads < OVERSIZE_BLIND_READS_ALARM) return;');
  const announce = body.indexOf("broadcast({ type: 'oversize-guard'");
  assert.ok(gate > 0 && threshold > gate && announce > threshold, 'gate, then threshold, then the alarm');
  const block = body.slice(gate, threshold);
  assert.match(block, /oversizeWatch\.blindReads = 0; oversizeWatch\.blindSince = null;\n\s*return;/, 'after a reconnect it takes 3 fresh failed reads');
  assert.match(block, /if \(!oversizeWatch\.downSaid\) \{/, 'logged once, not every 5 s');
  assert.match(block, /oversizeWatch\.downSaid = false;\s*$/, 'and said again after the next outage');
  assert.ok(body.indexOf('if (oversizeStartingUp(positionReadLiveness())) {') > threshold, "X34's startup grace is unchanged and still after the threshold");
});

// B (61's review): the adapter starts with tvConnected = false until its first health check, so for those first
// seconds feedKnownDown reads "down" and the blind alarm stays quiet. Harmless (X34's startup grace covers boot too);
// pinned so it is a known, tested behaviour: initial false -> no alarm until the first health check, then armed.
test('boot: the adapter reads "down" until its first health check, then the blind alarm is armed again', async () => {
  const { createNt8Bridge } = require('../nt8-tool-adapter.js');
  const ACCOUNT = 'TEST-ACCOUNT';
  const api = {
    health: async () => ({ ok: true, version: '1.3.0' }),
    accounts: async () => ({ accounts: [{ name: ACCOUNT, connection: 'Connected', cash_value: 25000, net_liquidation: 25000, realized_pnl: 0, unrealized_pnl: 0 }] }),
    positions: async () => ({ positions: [] }), orders: async () => ({ orders: [] }), executions: async () => ({ executions: [] }),
  };
  const market = { frontContract: async (r) => ({ contract: r + ' 12-26' }), getBars: async () => [], getQuote: async () => ({ last: 1, bid: 1, ask: 1, ageMs: 10 }) };
  const b = createNt8Bridge({ api, market, account: ACCOUNT, heartbeatMs: 0 });
  assert.equal(b.tvConnected, false, 'initial state before any health check');
  assert.equal(feedKnownDown(b), true, 'so the blind alarm is quiet at boot');
  await b.start(); // runs the first health check
  assert.equal(b.tvConnected, true, 'a connected account after the first health check');
  assert.equal(feedKnownDown(b), false, 'and the blind alarm is armed again');
  b.stop();
  assert.equal(feedKnownDown(b), true, 'a stopped bridge reads down again');
});
