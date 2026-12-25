'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fm = require('../follow-money');

// Made-up account numbers only.
const SLOTS = [
  { id: 's1', name: 'liucid 25', brokerAccount: 'LFE02500000000009' },
  { id: 's3', name: 'Tradify03', brokerAccount: 'TDFYG50100000001' },
  { id: 's4', name: 'paper', brokerAccount: 'Sim101' },
  { id: 's2', name: 'Apex old', brokerAccount: 'APEX00000000001', retired: true },
];

test('a position opening on another card\'s account switches the app to that card', () => {
  const d = fm.decideFollow({ reading: 'Sim101', slots: SLOTS, positions: { LFE02500000000009: [{ instrument: 'MNQ 12-26', quantity: 1 }] } });
  assert.equal(d.switchTo, 's1');
  assert.match(d.text, /Your trade is on liucid 25 \(LFE0…0009\), not paper\. The app switched to it, so its guards are watching now\./);
});

test('no switch when the account the app reads is in a trade too; it warns instead', () => {
  const d = fm.decideFollow({ reading: 'Sim101', slots: SLOTS, positions: { Sim101: [{ instrument: 'MNQ 12-26', quantity: 1 }], LFE02500000000009: [{ instrument: 'MNQ 12-26', quantity: 2 }] } });
  assert.equal(d.switchTo, undefined);
  assert.match(d.text, /open on both paper and liucid 25/);
});

test('no switch for an account with no card, a breached card, or the account already read', () => {
  assert.equal(fm.decideFollow({ reading: 'Sim101', slots: SLOTS, positions: { FTDFY00000000002: [{ quantity: 1 }] } }), null);
  assert.equal(fm.decideFollow({ reading: 'Sim101', slots: SLOTS, positions: { APEX00000000001: [{ quantity: 1 }] } }), null);
  assert.equal(fm.decideFollow({ reading: 'Sim101', slots: SLOTS, positions: { Sim101: [{ quantity: 1 }] } }), null);
});

test('round trips are counted from fills, including a reversal through zero', () => {
  const ex = [
    { side: 'Long', quantity: 1, time_utc: '2026-11-04T06:13:21Z' }, { side: 'Short', quantity: 1, time_utc: '2026-11-04T06:13:55Z' },
    { side: 'Buy', quantity: 2, time_utc: '2026-11-04T07:00:00Z' }, { side: 'Sell', quantity: 3, time_utc: '2026-11-04T07:01:00Z' }, { side: 'Buy', quantity: 1, time_utc: '2026-11-04T07:02:00Z' },
  ];
  assert.equal(fm.roundTrips(ex), 3, 'flat, then +2 to -1 (a close) and back to flat');
});

test('trades on another card that are missing from its journal are counted, so chat can say so', () => {
  const m = fm.missingTrades({ reading: 'Sim101', slots: SLOTS,
    executions: { LFE02500000000009: [{ side: 'Long', quantity: 1, time_utc: 'a' }, { side: 'Short', quantity: 1, time_utc: 'b' }] },
    journalCounts: { s1: 0 } });
  assert.equal(m.length, 1);
  assert.match(m[0].text, /1 trade on liucid 25 today isn't in its journal yet\. Switch to liucid 25 in Your accounts and the app files it\./);
  assert.equal(fm.missingTrades({ reading: 'Sim101', slots: SLOTS, executions: { LFE02500000000009: [{ side: 'Long', quantity: 1, time_utc: 'a' }, { side: 'Short', quantity: 1, time_utc: 'b' }] }, journalCounts: { s1: 1 } }).length, 0);
});

test('the account traded last is where you are trading', () => {
  const t = fm.tradingOn({ executions: { Sim101: [{ time_utc: '2026-11-04T05:00:00Z' }], LFE02500000000009: [{ time_utc: '2026-11-04T06:13:55Z' }] }, slots: SLOTS, reading: 'Sim101' });
  assert.equal(t.account, 'LFE02500000000009');
  assert.equal(t.card, 'liucid 25');
  assert.equal(t.mismatch, true);
});

// Server and screen wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const between = (a, b) => SRC.slice(SRC.indexOf(a), SRC.indexOf(b, SRC.indexOf(a)));
test('a tap and Follow the money switch through the same function, and following only reads', () => {
  assert.match(between("case 'account-switch': {", 'break;'), /switchActiveCard\(msg\.slotId, \{ force: !!msg\.force \}\)/);
  const f = between('async function runFollowMoney', 'function startAccountRadar');
  assert.match(f, /if \(!NT8_MODE/);
  assert.match(f, /followMoney\.decideFollow/);
  assert.match(f, /switchActiveCard\(d\.switchTo, \{ force: true \}\)/);
  assert.doesNotMatch(f, /placeOrder|closePosition|callTool\('trading_/, 'never sends anything');
  assert.match(SRC, /setInterval\(function \(\) \{ runFollowMoney\(\)/);
  assert.doesNotMatch(SRC, /account-switch-OLD-UNUSED/);
});
test('the switch keeps its open-position question word for word', () => {
  assert.match(SRC, /' instead and stops watching that position\.' \};/);
});
test('missed trades are said once per card and count, and the follow line survives the reload', () => {
  const r = between('async function runAccountRadar', 'function startAccountRadar');
  assert.match(r, /followMoney\.missingTrades/);
  assert.match(r, /radarState\.saidMissing\[key\]/);
  assert.match(between("case 'account-radar-get':", 'break;'), /followLine: fl\.text/);
  const ws = read('live-ws.js');
  assert.match(ws, /case 'account-followed':/);
  assert.match(ws, /if \(r\.followLine\) thread\(/);
  assert.match(read('v3-rail.jsx'), /Trading on: \{TO\.card\|\|TO\.masked\}/);
});
test('a screen that connects after the missed-trade line still gets it', () => {
  const r = between('async function runAccountRadar', 'function startAccountRadar');
  assert.match(r, /view\.missing = missing\.map/);
  assert.match(read('live-ws.js'), /\(r\.missing \|\| \[\]\)\.forEach\(function \(x\) \{ thread\(\{ id: 'missing-' \+ x\.slotId/);
});
