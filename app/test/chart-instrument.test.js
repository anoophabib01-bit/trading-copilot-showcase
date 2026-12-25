'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../core/chart-instrument');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const WS = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
const MNQ = 'CME_MINI_DL:MNQ1!', MGC = 'COMEX_MINI_DL:MGC1!';

test('the first read sets the instrument', () => {
  const t = C.createTracker();
  const r = t.observe(MNQ);
  assert.ok(r.changed && r.first);
  assert.strictEqual(t.root, 'MNQ');
});

test('a trader change needs two matching reads', () => {
  const t = C.createTracker(MNQ);
  assert.strictEqual(t.observe(MGC).changed, false);
  const r = t.observe(MGC);
  assert.ok(r.changed);
  assert.deepStrictEqual([r.from, r.to, r.sameInstrument], [MNQ, MGC, false]);
  assert.strictEqual(t.root, 'MGC');
});

test('the app own swap never counts, however long it lasts', () => {
  const t = C.createTracker(MNQ);
  for (let i = 0; i < 5; i++) assert.strictEqual(t.observe(MGC, { ownMove: true }).changed, false);
  assert.strictEqual(t.root, 'MNQ');
});

test('one stray read then back to normal changes nothing', () => {
  const t = C.createTracker(MNQ);
  t.observe(MGC);
  t.observe(MNQ);
  assert.strictEqual(t.observe(MGC).changed, false);
  assert.strictEqual(t.root, 'MNQ');
});

test('a read during the swap cannot half-confirm a later change', () => {
  const t = C.createTracker(MNQ);
  t.observe(MGC);
  t.observe(MGC, { ownMove: true });
  assert.strictEqual(t.observe(MGC).changed, false);
});

test('a contract roll is the same instrument', () => {
  const t = C.createTracker('CME_MINI:MNQ1!');
  t.observe(MNQ);
  assert.strictEqual(t.observe(MNQ).sameInstrument, true);
});

test('a failed read is ignored', () => {
  const t = C.createTracker(MNQ);
  assert.strictEqual(t.observe(null).changed, false);
  assert.strictEqual(t.symbol, MNQ);
});

test('the PO3 swap stays on the chart feed', () => {
  assert.strictEqual(C.pairedSymbol(MNQ), MGC);
  assert.strictEqual(C.pairedSymbol(MGC), MNQ);
  assert.strictEqual(C.pairedSymbol('CME_MINI:MNQ1!'), 'COMEX_MINI:MGC1!');
  assert.strictEqual(C.pairedSymbol('NYMEX_DL:MCL1!'), null);
});

test('sameInstrument compares families and allows unknowns', () => {
  assert.strictEqual(C.sameInstrument('MNQZ6', MNQ), true);
  assert.strictEqual(C.sameInstrument('MGCZ6', MNQ), false);
  assert.strictEqual(C.sameInstrument(null, MNQ), true);
});

test('an armed setup is only judged against its own instrument', () => {
  assert.match(SERVER, /sameInstrument\(setup\.symbol, quoted\)/);
  assert.match(SERVER, /fields = Object\.assign\(\{ symbol: chartTracker\.symbol/);
});

test('a real change clears per-instrument state', () => {
  const fn = SERVER.slice(SERVER.indexOf('function onChartInstrumentChanged'), SERVER.indexOf('async function pollChartInstrument'));
  for (const s of ['po3TrendCache', 'trendCacheByTF', 'lastMechanicalRead = null', 'clearArmedSetup()']) assert.ok(fn.includes(s), s);
});

test('V3 takes the instrument from the server, not from any quote', () => {
  assert.ok(!/r\.symbol\) call\(function \(u\) \{ u\.setInst/.test(WS));
  assert.match(WS, /case 'chart-instrument':/);
});

test('the exit mark refuses another instrument', () => { assert.match(SERVER, /Last exit was on/); });

test('an analysis that overlaps a change is thrown away', () => {
  assert.match(SERVER, /const startedOn = chartInstrumentGeneration/);
  assert.ok(SERVER.includes('if (startedOn !== chartInstrumentGeneration) return;'));
});
