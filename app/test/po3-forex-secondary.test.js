// node --test test/po3-forex-secondary.test.js
// A5: Power of 3 second symbol on a forex desk, read by instrument from the MetaTrader add-on's results.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fx = require('../po3-forex-secondary');
const { rootSymbol } = require('../nt8-parity');

const NOW = Date.parse('2026-11-18T09:00:00Z');
const ago = (s) => new Date(NOW - s * 1000).toISOString();
const r = (template, instrument, secsAgo = 10) => ({ template, at: ago(secsAgo), data: { instrument } });

test('the pair partner when the add-on sends its Power of 3 read', () => {
  const rows = [r('po3', 'XAUUSD'), r('po3', 'EURUSD'), r('po3', 'US100'), r('bias', 'US100'), r('fvg', 'US100')];
  assert.equal(fx.secondaryFor('XAUUSD', rows, NOW), 'EURUSD');
  assert.equal(fx.secondaryFor('EURUSD', rows, NOW), 'XAUUSD');
  assert.equal(fx.secondaryFor('US100', rows, NOW), 'XAUUSD');
});

test('no fresh partner read: the other instrument the add-on watches most, among those with a Power of 3 read', () => {
  const rows = [r('po3', 'XAUUSD'), r('po3', 'EURUSD', 600), r('po3', 'US100'), r('bias', 'US100'), r('engulf', 'GBPUSD'), r('bias', 'GBPUSD')];
  assert.equal(fx.secondaryFor('XAUUSD', rows, NOW), 'US100'); // EURUSD stale; GBPUSD has no po3 read
  const tie = [r('po3', 'XAUUSD'), r('po3', 'US100'), r('po3', 'AUDUSD')];
  assert.equal(fx.secondaryFor('XAUUSD', tie, NOW), 'AUDUSD'); // tie broken alphabetically, stable
});

test('nothing to watch: no primary, no other fresh Power of 3 read, junk rows', () => {
  assert.equal(fx.secondaryFor(null, [r('po3', 'EURUSD')], NOW), null);
  assert.equal(fx.secondaryFor('XAUUSD', [r('po3', 'XAUUSD'), r('bias', 'EURUSD')], NOW), null);
  assert.equal(fx.secondaryFor('XAUUSD', [null, {}, { template: 'po3', at: 'never', data: { instrument: 'EURUSD' } }], NOW), null);
  assert.equal(fx.secondaryFor('XAUUSD', undefined, NOW), null);
});

test('broker names are matched on the same root the desk reads results by', () => {
  const rows = [r('po3', 'EURUSD'), r('po3', 'XAUUSD')];
  assert.equal(fx.secondaryFor('xauusd', rows, NOW, rootSymbol), 'EURUSD');
});

test('step: announce real changes; a new session or symbol starts fresh; a first UNCLEAR stays quiet', () => {
  let s = fx.step(null, 'EURUSD', 'UNCLEAR', 100);
  assert.equal(s.announce, false);
  s = fx.step(s.state, 'EURUSD', 'ACCUMULATION', 100);
  assert.deepEqual([s.announce, s.prev], [true, 'UNCLEAR']);
  s = fx.step(s.state, 'EURUSD', 'ACCUMULATION', 100);
  assert.equal(s.announce, false);
  s = fx.step(s.state, 'US100', 'ACCUMULATION', 100);
  assert.deepEqual([s.announce, s.prev], [true, null]); // a different symbol is never compared with the old one's phase
  s = fx.step(s.state, 'US100', 'ACCUMULATION', 200);
  assert.deepEqual([s.announce, s.prev], [true, null]); // new session
});

test('the chat line matches the futures secondary watch', () => {
  assert.equal(fx.message('EURUSD', 'ACCUMULATION', 'MANIPULATION', '14:05:00', 'BULLISH', 'swept the range low'),
    'POWER OF 3 [EURUSD — secondary watch] — ACCUMULATION → MANIPULATION at 14:05:00 IST | 1H bias: BULLISH\nswept the range low');
  assert.equal(fx.message('EURUSD', null, 'ACCUMULATION', '14:05:00', null, ''), 'POWER OF 3 [EURUSD — secondary watch] — ACCUMULATION at 14:05:00 IST | 1H bias: unknown');
});

test('server: forex market only, read from results, cleared by stop, no chart switch', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const a = src.indexOf('function checkPo3ForexSecondary(');
  const body = src.slice(a, src.indexOf('\n}\n', a));
  assert.match(body, /if \(marketProfile\.profile\(\)\.market !== 'forex' \|\| !cloudSignals\.isCloud\(mcpBridge\)\) return null;/);
  assert.doesNotMatch(body, /chart_set_symbol|withChartLock|getFullBars|autoTriggerDebate/);
  assert.match(src, /if \(marketProfile\.profile\(\)\.market === 'forex'\) \{ \/\/ A5[^\n]*\n[^\n]*checkPo3ForexSecondary\(\)[^\n]*\n\s*fx\(\);\n\s*po3SecondaryMonitor\.interval = setInterval\(fx, PO3_MONITOR_INTERVAL_MS\);/);
  assert.match(src, /if \(po3SecondaryMonitor\.interval\) \{ clearInterval\(po3SecondaryMonitor\.interval\); po3SecondaryMonitor\.interval = null; \}/);
});
