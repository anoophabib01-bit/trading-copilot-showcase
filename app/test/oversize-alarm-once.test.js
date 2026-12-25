'use strict';
// 2026-11-13: the cloud desk cannot send orders, so the oversize guard runs
// alarm-only. With the desktop's act-fast settings (1 read, 2 s cooldown, no
// daily cap) it re-alarmed on every 5 s poll: 180 times for one 12-lot.
// An alarm-only guard warns ONCE per oversize position, again only when it changes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { alarmOnce } = require('../oversize-guard');

const P = (size, side, symbol) => ({ size, side: side || 'LONG', symbol: symbol || 'MNQZ6' });

test('first oversize read alarms', () => {
  const r = alarmOnce(null, P(12));
  assert.strictEqual(r.alarm, true);
  assert.ok(r.key);
});

test('the same position on the next poll does not alarm again', () => {
  const first = alarmOnce(null, P(12));
  assert.strictEqual(alarmOnce(first.key, P(12)).alarm, false);
});

test('a size change alarms again', () => {
  const first = alarmOnce(null, P(12));
  assert.strictEqual(alarmOnce(first.key, P(14)).alarm, true);
  assert.strictEqual(alarmOnce(first.key, P(5)).alarm, true);
});

test('a flipped side or another symbol alarms again', () => {
  const first = alarmOnce(null, P(12));
  assert.strictEqual(alarmOnce(first.key, P(12, 'SHORT')).alarm, true);
  assert.strictEqual(alarmOnce(first.key, P(12, 'LONG', 'MGCZ6')).alarm, true);
});

test('signed and unsigned sizes are the same position', () => {
  const first = alarmOnce(null, P(-12, 'SHORT'));
  assert.strictEqual(alarmOnce(first.key, P(12, 'SHORT')).alarm, false);
});

test('server.js gates the alarm-only branch on alarmOnce and clears it inside the cap', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const i = src.indexOf('if (!cfg.canAct) {');
  assert.ok(i > 0);
  const branch = src.slice(i, src.indexOf('telegramBot.notify', i));
  assert.match(branch, /oversizeGuard\.alarmOnce\(oversizeAlarmKey, pos\)/);
  assert.match(branch, /if \(!once\.alarm\) return;/);
  assert.match(src, /oversizeState = verdict\.state;\s*\n\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(oversizeAlarmClears\(pos, cfg\)\) oversizeAlarmKey = null;/);
});
