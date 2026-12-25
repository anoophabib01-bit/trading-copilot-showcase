'use strict';
// ── cadx-entry-height.test.js (2026-09-22) ────────────────────────────────
// The entry-height finding rests entirely on ATR being computed correctly, and
// on the episode splitter not inventing or losing signals. Both are pinned here.

const test = require('node:test');
const assert = require('node:assert');
const H = require('../scripts/cadx-entry-height');

function flatBar(high, low, close) { return { high, low, close }; }

test('ATR of a flat series is the bar range', () => {
  const bars = [];
  for (let k = 0; k < 20; k++) bars.push(flatBar(100, 90, 95));
  assert.equal(H.atr(bars, 19, 14), 10);
});

test('ATR uses TRUE RANGE, so a gap counts', () => {
  // Previous close 95, this bar high 130 / low 125: the gap makes TR 35, not 5.
  const bars = [];
  for (let k = 0; k < 19; k++) bars.push(flatBar(100, 90, 95));
  bars.push(flatBar(130, 125, 128));
  assert.equal(H.atr(bars, 19, 1), 35);
});

test('ATR refuses to answer without enough history', () => {
  const bars = [flatBar(100, 90, 95), flatBar(100, 90, 95)];
  assert.equal(H.atr(bars, 1, 14), null);
  assert.equal(H.atr(bars, 0, 1), null);
});

test('ATR averages over the requested window only', () => {
  const bars = [];
  for (let k = 0; k < 10; k++) bars.push(flatBar(100, 90, 95));   // TR 10
  bars.push(flatBar(120, 110, 115));                               // gap up, TR large
  const a2 = H.atr(bars, 10, 2);
  const a10 = H.atr(bars, 10, 10);
  assert.ok(a2 > a10, 'a short window must weight the recent wide bar more');
});

test('the episode splitter neither loses nor duplicates a signal', () => {
  const mk = (file, dayOffset) => ({ file, t: dayOffset * 86400, day: 'd' + dayOffset, ratio: 1, hit: false });
  const rows = [mk('a.json', 0), mk('a.json', 0.1), mk('a.json', 10), mk('b.json', 0), mk('b.json', 0.2)];
  const eps = H.episodes(rows);
  assert.equal(eps.reduce((n, e) => n + e.rows.length, 0), rows.length);
  assert.equal(eps.length, 3);
});

test('the documented split point is the one the study reports', () => {
  assert.equal(H.SPLIT, 1.4);
});
