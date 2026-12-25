'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const er = require('../exit-read');

test('inside the break the read is withheld, with the minutes left', () => {
  const r = er.plainRead({ verdict: 'COOLING', minutesSince: 6 }, { cooldownMinutes: 15 });
  assert.match(r.text, /On your break · 9 min left/);
  assert.match(r.text, /after your break/);
  assert.equal(r.tone, 'wait');
});

test('a small drift is called no meaningful move, not a direction', () => {
  assert.match(er.plainRead({ verdict: 'NO_READ', quality: 'NEUTRAL' }, {}).text, /No meaningful move since your exit/);
});

test('a move your way says your direction held; a move against says the exit saved you', () => {
  const early = er.plainRead({ verdict: 'ABOVE', quality: 'EARLY', atrUnits: 1.42, side: 'LONG' }, {});
  assert.match(early.text, /kept going your way \(1\.4× normal range\)/);
  assert.match(early.text, /next setup at a level/);
  const well = er.plainRead({ verdict: 'BELOW', quality: 'WELL', atrUnits: -2, side: 'LONG' }, {});
  assert.match(well.text, /turned against your long \(2× normal range\), so your exit saved you/);
});

test('a different instrument or missing data gives the reason, never a number', () => {
  assert.match(er.plainRead({ verdict: 'MISMATCH', reason: 'different instrument' }, {}).text, /different instrument/);
  assert.match(er.plainRead({ verdict: 'UNKNOWN', reason: null }, {}).text, /No reading yet/);
});

test('an exit from an earlier day says the live read runs on the day of the exit', () => {
  const r = er.plainRead({ verdict: 'ABOVE', quality: 'EARLY', atrUnits: 3 }, { sameDay: false, date: '02/11/2026' });
  assert.match(r.text, /02\/11\/2026/);
  assert.match(r.text, /day of the exit/);
});

test('the last exit names its instrument, from the saved trade', () => {
  assert.equal(er.rootOf('MGCZ6'), 'MGC');
  assert.equal(er.rootOf('MNQ 12-26'), 'MNQ');
  assert.equal(er.rootOf(null), null);
  const t = er.lastExitRow({ '2026-11-02': [{ x: 5, xp: 28100, symbol: 'MNQZ6' }], '2026-11-03': [{ x: 9, xp: 3938.9, symbol: 'MGCZ6', side: 'LONG' }, { x: 7, xp: null }] });
  assert.equal(t.xp, 3938.9);
  assert.equal(er.rootOf(t.symbol), 'MGC');
});

// Wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
test('the server reads the exit on its own instrument by name, and Level Watch shows it as a level', () => {
  const fn = SRC.slice(SRC.indexOf('async function runLastExitRead'), SRC.indexOf('function startLevelWatch'));
  assert.match(fn, /mcpBridge\.getBars\(root, '5', 120\)/);
  assert.match(fn, /exitDrift\.computeExitDrift/);
  assert.match(fn, /cooldownMinutes/);
  const lw = SRC.slice(SRC.indexOf('async function runLevelWatch'), SRC.indexOf('async function runLastExitRead'));
  assert.match(lw, /label: 'Last exit'/);
});
test('pp-state passes the instrument, the panel stops its own sum in NinjaTrader mode, and Copy exit price replaces the mark', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8'), /symbol: t\.symbol \|\| null/);
  const ws = fs.readFileSync(path.join(UI, 'live-ws.js'), 'utf8');
  assert.match(ws, /case 'last-exit-read':/);
  assert.match(ws, /if \(window\.PP_EXIT_SERVER\) return;/);
  assert.match(fs.readFileSync(path.join(UI, 'v2-left.jsx'), 'utf8'), /Copy exit price/);
});
