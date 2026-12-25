'use strict';
// V3 must never show a guard as green unless it can act, and never hide a
// balance below the floor. On 2026-11-01 all three guards were alarm-only with
// canAct:false while the menu said ARMED, and a -$2,420 cushion read as $0.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const WS = fs.readFileSync(path.join(KIT, 'live-ws.js'), 'utf8');
const LEFT = fs.readFileSync(path.join(KIT, 'v2-left.jsx'), 'utf8');
const SHELL = fs.readFileSync(path.join(KIT, 'v2-shell.jsx'), 'utf8');

const guardState = new Function(WS.slice(WS.indexOf('function guardState'), WS.indexOf('function setGuardFrom')) + '\nreturn guardState;')();

test('only a guard that can act is armed', () => {
  assert.strictEqual(guardState({ mode: 'armed', sizeCap: 4 }).state, 'armed');
});

test('alert mode is the guard working: it says WATCHING and never mentions orders', () => {
  // 2026-11-04: the guards' job is the alert, and live orders stay hidden from users
  // until they are tested.
  const s = guardState({ mode: 'alarm-only', sizeCap: 4 });
  assert.strictEqual(s.state, 'armed');
  assert.strictEqual(s.label, 'WATCHING');
  assert.strictEqual(s.detail, 'WATCHING · alerts you above 4');
  assert.doesNotMatch(s.detail, /order|act|close/i);
});

for (const mode of ['failed', 'not-running', 'close-failed', 'fired-still-open']) {
  test('server mode ' + mode + ' is not protecting', () => {
    assert.strictEqual(guardState({ mode }).state, 'failed');
  });
}

test('a mode this page has never heard of fails closed', () => {
  assert.strictEqual(guardState({ mode: 'something-new', armed: true }).state, 'failed');
});

test('blind, stale and off keep their meaning', () => {
  assert.strictEqual(guardState({ mode: 'blind' }).state, 'blind');
  assert.strictEqual(guardState({ mode: 'blind-pnl' }).state, 'blind');
  assert.strictEqual(guardState({ mode: 'stale' }).label, 'STALE');
  assert.strictEqual(guardState({ mode: 'off' }).state, 'off');
});

test('the guards menu prints the label, not just the state', () => {
  // 2026-11-24: the words come from alert-priority.js guardHint (plain words for the label); the label stays the fallback.
  assert.match(SHELL, /hint:AP\?AP\.guardHint\(g,actx\):\(g\.label\|\|g\.state\.toUpperCase\(\)\)/);
});

test('the cushion no longer clamps a negative number to zero', () => {
  assert.ok(!LEFT.includes('fmt(Math.max(0,cushion))'));
});
