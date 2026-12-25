'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tradeDate, openFvgs, computeKeyLevels, levelsText } = require('../key-levels.js');

const utc = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min) / 1000;
const bar = (time, open, high, low, close) => ({ time, open, high, low, close, volume: 1 });

test('18:00 ET belongs to the next trading day under EST', () => {
  assert.equal(tradeDate(utc(2026, 11, 1, 23, 0)), '2026-11-02');
  assert.equal(tradeDate(utc(2026, 11, 1, 22, 59)), '2026-11-01');
});

test('18:00 ET belongs to the next trading day under EDT', () => {
  assert.equal(tradeDate(utc(2026, 7, 1, 22, 0)), '2026-07-02');
  assert.equal(tradeDate(utc(2026, 7, 1, 21, 59)), '2026-07-01');
});

test('week open is the first bar after 18:00 ET Sunday', () => {
  const h1 = [bar(utc(2026, 10, 30, 19), 10, 11, 9, 10), bar(utc(2026, 11, 1, 23), 28587, 28600, 28580, 28590), bar(utc(2026, 11, 2, 0), 28590, 28610, 28585, 28600)];
  assert.equal(computeKeyLevels({ h1 }).weekOpen, 28587);
});

test('month open is the first session of the month', () => {
  const h1 = [bar(utc(2026, 10, 30, 19), 10, 11, 9, 10), bar(utc(2026, 11, 1, 23), 28587, 28600, 28580, 28590)];
  assert.equal(computeKeyLevels({ h1 }).monthOpen, 28587);
});

test('a month starting midweek keeps its own open, separate from the week', () => {
  const h1 = [bar(utc(2026, 9, 27, 22), 100, 101, 99, 100), bar(utc(2026, 9, 30, 22), 200, 201, 199, 200)];
  const l = computeKeyLevels({ h1 });
  assert.equal(l.weekOpen, 100);
  assert.equal(l.monthOpen, 200);
});

test('previous day high and low come from the prior trading day', () => {
  const h1 = [
    bar(utc(2026, 10, 28, 14), 1, 2, 1, 1),
    bar(utc(2026, 10, 29, 14), 100, 150, 90, 120),
    bar(utc(2026, 10, 29, 15), 120, 170, 110, 130),
    bar(utc(2026, 10, 30, 14), 130, 140, 80, 100),
  ];
  const l = computeKeyLevels({ h1 });
  assert.deepEqual([l.pdh, l.pdl], [170, 90]);
  assert.deepEqual([l.todayHigh, l.todayLow], [140, 80]);
});

test('previous week high and low come from the prior week', () => {
  const h1 = [
    bar(utc(2026, 10, 19, 14), 1, 2, 1, 1),
    bar(utc(2026, 10, 26, 14), 100, 300, 50, 120),
    bar(utc(2026, 10, 29, 14), 100, 200, 40, 120),
    bar(utc(2026, 11, 2, 14), 130, 140, 80, 100),
  ];
  const l = computeKeyLevels({ h1 });
  assert.deepEqual([l.pwh, l.pwl], [300, 40]);
});

test('too little history gives null, never a wrong number', () => {
  const l = computeKeyLevels({ h1: [bar(utc(2026, 11, 2, 14), 130, 140, 80, 100)] });
  assert.equal(l.pdh, null);
  assert.equal(l.pwh, null);
  assert.equal(computeKeyLevels({ h1: [] }).weekOpen, null);
});

test('the oldest day and week in the history may be partial, so they give no prior level', () => {
  const h1 = [bar(utc(2026, 10, 29, 14), 100, 150, 90, 120), bar(utc(2026, 10, 30, 14), 130, 140, 80, 100)];
  const l = computeKeyLevels({ h1 });
  assert.equal(l.pdh, null);
  assert.equal(l.pwh, null);
});

test('a bullish gap left open is found', () => {
  const m15 = [bar(1, 10, 11, 9, 10), bar(2, 11, 15, 11, 15), bar(3, 15, 16, 14, 15)];
  assert.deepEqual(openFvgs(m15), [{ direction: 'BULLISH', gapLow: 11, gapHigh: 14, time: 3 }]);
});

test('a bearish gap left open is found', () => {
  const m15 = [bar(1, 20, 21, 19, 20), bar(2, 19, 19, 15, 15), bar(3, 15, 16, 14, 15)];
  assert.deepEqual(openFvgs(m15), [{ direction: 'BEARISH', gapLow: 16, gapHigh: 19, time: 3 }]);
});

test('a gap filled by a later bar is not open', () => {
  const m15 = [bar(1, 10, 11, 9, 10), bar(2, 11, 15, 11, 15), bar(3, 15, 16, 14, 15), bar(4, 15, 15, 10, 12)];
  assert.deepEqual(openFvgs(m15), []);
});

test('a gap partly traded into stays open', () => {
  const m15 = [bar(1, 10, 11, 9, 10), bar(2, 11, 15, 11, 15), bar(3, 15, 16, 14, 15), bar(4, 15, 15, 12, 13)];
  assert.equal(openFvgs(m15).length, 1);
});

test('newest gaps come first, up to the limit', () => {
  const rising = Array.from({ length: 12 }, (_, i) => bar(i, i * 10, i * 10 + 2, i * 10 - 2, i * 10));
  const found = openFvgs(rising, 2);
  assert.equal(found.length, 2);
  assert.ok(found[0].time > found[1].time);
});

test('levelsText names what it has and skips what it lacks', () => {
  const text = levelsText({ weekOpen: 28587, monthOpen: null, pdh: 1, pdl: 2, pwh: null, pwl: null, todayHigh: 3, todayLow: 4, swingHighs: [], swingLows: [], fvgs: [{ direction: 'BULLISH', gapLow: 5, gapHigh: 6 }] });
  assert.ok(text.includes('W.O. 28587'));
  assert.ok(!text.includes('M.O.'));
  assert.ok(text.includes('Zones: BULLISH FVG 5-6'));
});

test('levelsText with nothing says so', () => {
  assert.equal(levelsText(computeKeyLevels({ h1: [] })), 'no key levels drawn');
});

test('session ranges use the 18:00-20:00 and 20:00-00:00 ET blocks of the latest day', () => {
  const m5 = [
    bar(utc(2026, 10, 30, 19), 1, 999, 1, 1),
    bar(utc(2026, 11, 1, 23, 0), 28587, 28725, 28600, 28700),
    bar(utc(2026, 11, 2, 0, 55), 28700, 28710, 28582.75, 28690),
    bar(utc(2026, 11, 2, 1, 0), 28700, 28817, 28692.5, 28800),
    bar(utc(2026, 11, 2, 4, 55), 28800, 28810, 28770, 28790),
    bar(utc(2026, 11, 2, 5, 0), 28790, 40000, 1, 28790),
  ];
  const { sessions } = computeKeyLevels({ m5 });
  assert.deepEqual(sessions, [
    { name: '18:00-20:00 ET', high: 28725, low: 28582.75 },
    { name: '20:00-00:00 ET', high: 28817, low: 28692.5 },
  ]);
});

test('a session with no bars yet is left out', () => {
  const m5 = [bar(utc(2026, 11, 1, 23, 0), 1, 2, 0.5, 1)];
  assert.equal(computeKeyLevels({ m5 }).sessions.length, 1);
});

test('levelsText lists session ranges as zones', () => {
  const m5 = [bar(utc(2026, 11, 1, 23, 0), 1, 2, 0.5, 1)];
  assert.ok(levelsText(computeKeyLevels({ m5 })).includes('Zones: 18:00-20:00 ET 0.5-2'));
});
