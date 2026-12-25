'use strict';
// app/cloud-signals.js (Connector 1.0 Phase 4): on the cloud desk the watchers read the Connector's results instead of
// bars. These check the round trip bars -> result (connector-signals.js, which the C# matches through the shared
// vectors) -> cloud-signals.js gives the watchers EXACTLY what the app's own detectors return on the same bars,
// and that nothing changes off the cloud desk (the local app never takes the result path).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cloud = require('../cloud-signals');
const cs = require('../connector-signals');
const det = require('../detectors');
const playbookC = require('../playbook-c');
const { readHTF } = require('../htf-alignment');
const { computeAmdPhase } = require('../amd-phase');
const { classifyTrendStrength } = require('../trend-strength');

const V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'connector', 'vectors', 'signals.json'), 'utf8'));
const S = Object.fromEntries(Object.entries(V.series).map(([k, a]) => [k, a.map(([time, open, high, low, close]) => ({ time, open, high, low, close }))]));
const slice = (r) => S[r.s].slice(r.from, r.to);
const casesOf = (t, keep = () => true) => V.cases.filter((c) => c.template === t && keep(c));

test('engulf: the cloud path hands the watcher the same direction, Playbook C verdict and level hits as the bars would', () => {
  const cases = casesOf('engulf', (c) => c.expect.direction);
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    const bars = slice(c.closed), ctx = c.ctx;
    const e = cloud.engulfFromResult(cs.engulfResult(c.tf, bars, ctx));
    assert.deepEqual(e.engulf, det.detectEngulfFromBars(bars));
    const p = playbookC.validateEngulfPlaybookC(bars, e.engulf.direction, ctx.pdhpdl, ctx.structure15m);
    assert.deepEqual(e.pbc, { valid: p.valid, stage: p.stage, reason: p.reason, structure: p.structure });
    const sw = det.getSwingLevels(bars);
    const pool = [ctx.pdhpdl && { name: 'PDH', price: ctx.pdhpdl.pdh }, ctx.pdhpdl && { name: 'PDL', price: ctx.pdhpdl.pdl }, ctx.pwhpwl && { name: 'PWH', price: ctx.pwhpwl.pwh }, ctx.pwhpwl && { name: 'PWL', price: ctx.pwhpwl.pwl },
      ...sw.swingHighs.map((p) => ({ name: 'swing high', price: p })), ...sw.swingLows.map((p) => ({ name: 'swing low', price: p }))].filter(Boolean);
    assert.deepEqual(e.near, playbookC.nearbyKeyLevels(bars[bars.length - 1], pool)); // the server's own pool, built the way the fire site builds it
    assert.deepEqual(e.bar, bars[bars.length - 1]);
    assert.deepEqual(e.fullBars[e.fullBars.length - 1], bars[bars.length - 1]); // the reject key and the trigger bar read the last bar
  }
});

test('fvg and sfp: the cloud path equals detectFVGFromBars / detectSFPFromBars on the same bars', () => {
  for (const c of casesOf('fvg')) assert.deepEqual(cloud.fvgFromResult(cs.fvgResult(c.tf, slice(c.closed))).fvg, det.detectFVGFromBars(slice(c.closed)));
  for (const c of casesOf('sfp')) {
    const bars = slice(c.closed), r = cloud.sfpFromResult(cs.sfpResult(c.tf, bars, c.pdhpdl));
    const sw = det.getSwingLevels(bars);
    const levels = { highs: [...(c.pdhpdl ? [c.pdhpdl.pdh] : []), ...sw.swingHighs], lows: [...(c.pdhpdl ? [c.pdhpdl.pdl] : []), ...sw.swingLows] };
    assert.deepEqual(r.sfp, det.detectSFPFromBars(bars, levels));
    assert.deepEqual(r.fvg, det.detectFVGFromBars(bars));
    assert.deepEqual(r.bar, bars[bars.length - 1]);
  }
});

test('bias: readHTFNow, get4HTrend and po3TrendRead read the same answers from one bias result', () => {
  for (const c of casesOf('bias')) {
    const d = cs.biasResult(slice(c.c15), slice(c.c60), slice(c.b240), slice(c.b60f));
    const h = cloud.htfFromBias(d), want = readHTF(slice(c.c15), slice(c.c60));
    for (const k of ['bias', 'reason', 'structure15m', 'structure1h', 'confirmation', 'ok']) assert.deepEqual(h[k], want[k], k);
    const t = cloud.trend1hFromBias(d), tw = classifyTrendStrength(slice(c.b60f));
    assert.equal(t.direction, tw.direction); assert.equal(t.label, tw.label); assert.equal(t.score, tw.score);
    assert.equal(d.trend4h, det.classifyTrendFromBars(slice(c.b240)));
  }
});

test('po3: the cloud path equals computeAmdPhase; a Connector outside its session reads UNCLEAR, never a phase', () => {
  for (const c of casesOf('po3', (x) => x.session)) {
    const r = cloud.amdFromResult(cs.po3Result(slice(c.bars), c.bias, c.session));
    assert.deepEqual(r, computeAmdPhase(slice(c.bars), c.bias, c.session.start, 4));
  }
  assert.equal(cloud.amdFromResult(cs.po3Result([], 'bullish', null)).phase, 'UNCLEAR');
});

test('ema_cross and adx: the cloud path equals the detectors\' signals (the fields the watchers record)', () => {
  const pickD = (s) => s && { direction: s.direction, barTime: s.barTime, entryRef: s.entryRef, emaFast: s.emaFast, emaSlow: s.emaSlow, spreadPoints: s.spreadPoints, atr: s.atr, bar: { open: s.bar.open, high: s.bar.high, low: s.bar.low, close: s.bar.close } };
  let fired = 0;
  for (const c of casesOf('ema_cross')) {
    const bars = slice(c.bars);
    const want = bars.length >= 40 ? det.detectEmaCrossFromBars(bars, { fast: 9, slow: 15 }) : null;
    assert.deepEqual(pickD(cloud.emaCrossFromResult(cs.emaCrossResult(c.tf, bars))), pickD(want));
    if (want) fired++;
  }
  assert.ok(fired >= 2);
  const pickA = (s) => s && { direction: s.direction, barTime: s.barTime, entryRef: s.entryRef, adx: s.adx, plusDI: s.plusDI, minusDI: s.minusDI, priorHigh: s.priorHigh, atr: s.atr, barHeightPoints: s.barHeightPoints };
  fired = 0;
  for (const c of casesOf('adx')) {
    const bars = slice(c.closed);
    const want = bars.length >= 120 ? det.detectAdxBreakoutFromBars(bars.concat([bars[bars.length - 1]]), { period: 14, adxMin: 35, lookback: 10 }) : null;
    assert.deepEqual(pickA(cloud.adxFromResult(cs.adxResult(c.tf, bars))), pickA(want));
    if (want) fired++;
  }
  assert.ok(fired >= 1);
});

test('off the cloud desk nothing is read from results, so the local app keeps reading bars', () => {
  const rows = [{ template: 'bias', instrument: 'MNQ', at: new Date().toISOString(), data: { htf: { bias: 'bullish' } } }];
  const local = { resultsSupported: null, resultFor: () => rows[0] };       // the desktop NinjaTrader bridge (no /watch)
  const failed = { resultsSupported: false, resultFor: () => rows[0] };
  assert.equal(cloud.pick(local, 'bias', 'MNQ'), null);
  assert.equal(cloud.pick(failed, 'bias', 'MNQ'), null);
  assert.equal(cloud.pick(null, 'bias', 'MNQ'), null);
  assert.equal(cloud.pick({ resultsSupported: true }, 'bias', 'MNQ'), null); // TradingView bridge: no resultFor at all
});

test('on the cloud desk pick() asks for the timeframe and freshness, through the adapter\'s resultFor', () => {
  const calls = [];
  const bridge = { resultsSupported: true, resultFor: (t, root, age, where) => { calls.push([t, root, age, where && where({ tf: 15 }), where && where({ tf: 60 })]); return { data: { tf: 15, direction: 'BULLISH' } }; } };
  assert.equal(cloud.pick(bridge, 'engulf', 'MNQ', 15).direction, 'BULLISH');
  assert.deepEqual(calls[0], ['engulf', 'MNQ', cloud.FRESH_MS, true, false]);
  assert.equal(cloud.pick(bridge, 'bias', 'MNQ').tf, 15);
  assert.equal(calls[1][3], null); // no timeframe filter when none was asked
});

test('changed(): a watcher is nudged once per new bar (or PO3 phase), never on the first sighting or a repeat', () => {
  const seen = new Map();
  const root = (s) => String(s).toUpperCase();
  const row = (t, tf, data) => ({ check_id: t + '.MNQ' + (tf ? '.' + tf : ''), template: t, instrument: 'MNQ', data: Object.assign({ tf }, data) });
  assert.deepEqual(cloud.changed([row('engulf', 15, { trigger: { t: 100 } }), row('po3', null, { phase: 'ACCUMULATION', session_start: 1 })], seen, root), []);
  assert.deepEqual(cloud.changed([row('engulf', 15, { trigger: { t: 100 } })], seen, root), []);
  assert.deepEqual(cloud.changed([row('engulf', 15, { trigger: { t: 1000 } }), row('po3', null, { phase: 'MANIPULATION', session_start: 1 })], seen, root),
    [{ template: 'engulf', root: 'MNQ', tf: 15 }, { template: 'po3', root: 'MNQ', tf: null }]);
  assert.deepEqual(cloud.changed([row('levels', null, { last: 1 }), row('open_trade', null, { qty: 1 })], seen, root), []); // slice A never nudges
});
