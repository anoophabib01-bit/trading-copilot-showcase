'use strict';
// app/connector-signals.js: the chart-check results the Connector sends (Connector 1.0 Phase 4). These pin the
// pieces the vectors cannot: that each builder is the app's own detector (not a copy), and the session clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const cs = require('../connector-signals');
const det = require('../detectors');
const { computeAmdPhase } = require('../amd-phase');
const { checkWatchEvent } = require('../../supabase/functions/_shared/connector-watch.js');

const bar = (time, open, high, low, close) => ({ time, open, high, low, close });
// A bearish candle, then a bullish one that takes out both extremes and covers the body.
const engulfBars = [bar(0, 100, 101, 99, 100), bar(900, 103, 104, 98, 99), bar(1800, 98.5, 105, 97, 104.5)];

test('engulf: the direction is detectEngulfFromBars, and a result carries Playbook C\'s verdict', () => {
  const r = cs.engulfResult(15, engulfBars, { structure15m: 'bullish', pdhpdl: { pdh: 110, pdl: 90 } });
  assert.equal(r.direction, det.detectEngulfFromBars(engulfBars).direction);
  assert.equal(r.direction, 'BULLISH');
  assert.equal(r.pbc.stage, 'data'); // 3 bars cannot carry a structure read: the local watcher refuses it too
  assert.deepEqual(r.trigger, { t: 1800, o: 98.5, h: 105, l: 97, c: 104.5 });
  assert.equal(r.pdh, 110);
});

test('engulf: no pattern, no verdict, no levels', () => {
  const r = cs.engulfResult(15, engulfBars.slice(0, 2), {});
  assert.equal(r.direction, null); assert.equal(r.pbc, null); assert.deepEqual(r.near, []);
});

test('fvg and sfp read the last closed bars the way the watchers do', () => {
  const up = [bar(0, 100, 101, 99, 100.5), bar(900, 100.5, 104, 100, 103.5), bar(1800, 103.5, 106, 102, 105)];
  assert.deepEqual(cs.fvgResult(30, up), { tf: 30, trigger: { t: 1800, o: 103.5, h: 106, l: 102, c: 105 }, direction: 'BULLISH', gap_low: 101, gap_high: 102 });
  const raid = [bar(0, 100, 102, 99, 101), bar(900, 101, 104, 100, 103), bar(1800, 103, 105, 101, 102)];
  const s = cs.sfpResult(30, raid, { pdh: 104.5, pdl: 95 });
  assert.deepEqual(s.sfp, { direction: 'BEARISH', level: 104.5, wick: 105 });
  assert.deepEqual(s.highs, [104.5]);
});

test('po3: outside a session there is no phase; inside, it is computeAmdPhase', () => {
  const bars = [bar(1000, 100, 102, 99, 101), bar(1900, 101, 103, 100, 102), bar(2800, 102, 102.5, 98, 99)];
  const out = cs.po3Result(bars, 'bullish', null);
  assert.equal(out.phase, null); assert.equal(out.reason, 'outside session window');
  const r = cs.po3Result(bars, 'bullish', { name: 'NY', start: 1000 });
  const want = computeAmdPhase(bars, 'bullish', 1000, 4);
  assert.equal(r.phase, want.phase); assert.equal(r.reason, want.reason); assert.equal(r.session, 'NY');
});

test('the session clock: the latest window that opened today on the IST clock, across the US clock change', () => {
  const W = [{ name: 'London', tz: 'Europe/London', startLocal: '08:00' }, { name: 'NY', tz: 'America/New_York', startLocal: '09:30' }];
  assert.deepEqual(cs.sessionStartFor(Date.parse('2026-11-02T15:00:00Z'), W), { name: 'NY', start: Date.parse('2026-11-02T14:30:00Z') / 1000 });
  assert.deepEqual(cs.sessionStartFor(Date.parse('2026-10-30T15:00:00Z'), W), { name: 'NY', start: Date.parse('2026-10-30T13:30:00Z') / 1000 });
  assert.deepEqual(cs.sessionStartFor(Date.parse('2026-10-20T10:00:00Z'), W), { name: 'London', start: Date.parse('2026-10-20T07:00:00Z') / 1000 });
  assert.equal(cs.sessionStartFor(Date.parse('2026-10-30T02:00:00Z'), W), null);
});

test('ema_cross and adx refuse a short history the way their watchers do', () => {
  const few = Array.from({ length: 30 }, (_, i) => bar(i * 900, 100 + i, 101 + i, 99 + i, 100.5 + i));
  assert.equal(cs.emaCrossResult(15, few).signal, null);
  assert.equal(cs.adxResult(60, few).signal, null);
});

test('every builder\'s result passes connector-ingest\'s judge (no price series, under the size cap)', () => {
  const many = Array.from({ length: 140 }, (_, i) => bar(i * 900, 100 + Math.sin(i / 5) * 5, 102 + Math.sin(i / 5) * 5, 98 + Math.sin(i / 5) * 5, 101 + Math.sin(i / 5) * 5));
  const results = {
    engulf: cs.engulfResult(15, many.slice(-39), { structure15m: 'bullish' }),
    fvg: cs.fvgResult(30, many.slice(-5)),
    sfp: cs.sfpResult(30, many.slice(-39), { pdh: 120, pdl: 80 }),
    bias: cs.biasResult(many.slice(-39), many.slice(-39), many.slice(-5), many.slice(-30)),
    po3: cs.po3Result(many.slice(-40), 'bearish', { name: 'NY', start: many[110].time }),
    ema_cross: cs.emaCrossResult(15, many.slice(-120)),
    adx: cs.adxResult(60, many),
  };
  const at = new Date().toISOString();
  for (const [t, data] of Object.entries(results)) {
    const r = checkWatchEvent({ kind: 'watch', at, data: { check: t + '.MNQ', template: t, instrument: 'MNQ', at, data } });
    assert.equal(r.ok, true, t + ': ' + r.why);
  }
});
