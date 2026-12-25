'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const SRC = read('v3-payout.jsx');
const open = new Function(SRC.slice(SRC.indexOf('function ppCockpitOpen'), SRC.indexOf('// Seconds left in the cooldown')) + '\nreturn ppCockpitOpen;')();
const win = { name: 'NY', left: 100 };

test('the cockpit never opens itself, even in a live session', () => { assert.strictEqual(open({ win, now: 1 }), false); });
test('End Day closes it for the rest of the day', () => { assert.strictEqual(open({ win, ended: true, manual: true, now: 1 }), false); });
test('stepping out lasts only until the timer ends', () => {
  assert.strictEqual(open({ win, manual: true, stepOutUntil: 100, now: 50 }), false);
  assert.strictEqual(open({ win, manual: true, stepOutUntil: 100, now: 101 }), true);
});
test('it can be entered by hand', () => { assert.strictEqual(open({ manual: true, win: null, now: 1 }), true); });
test('the session clock lives in the left panel, and in the corner at full screen', () => {
  assert.match(SRC, /aria-label="Session clock"/);
  assert.match(read('v2-left.jsx'), /<PPSessionClock\/>/);
  assert.match(read('Workspace live.html'), /full&&<PPSessionClock corner\/>/);
  assert.match(SRC, /corner\?\{position:'fixed',left:8,bottom:8,zIndex:61\}/);
});
test('it sits under tickets and toasts, so nothing urgent is hidden', () => {
  assert.match(SRC, /zIndex:60/);
  assert.match(read('v2-shell.jsx'), /position:'absolute',inset:0,zIndex:80/);
});
test('all three are on the live screen', () => {
  assert.match(read('v2-tabs.jsx'), /<PPPayoutClock\/>/);
  assert.match(read('v2-tabs.jsx'), /<PPShadowLedger\/>/);
  assert.match(read('Workspace live.html'), /<PPCockpit /);
});
test('a closed trade and a size raise are priced in days', () => {
  assert.match(read('live-ws.js'), /' · payout ' \+ window\.ppDaysText\(t\.pnl\)/);
  assert.match(read('live-ws.js'), /on payout per trade/);
});
