'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the broker feed only triggers a full state read when the account moved', () => {
  const ws = read('live-ws.js');
  const at = ws.indexOf("case 'tv-broker-account':");
  // Bounded by the case's own `break;`, not a fixed character count: the guard has to be IN this case, and a
  // fixed 300-character window broke the first time someone explained the guard in a comment (2026-11-20).
  assert.match(ws.slice(at, ws.indexOf('break;', at)), /brokerKey !== lastBrokerKey/);
});

test('a refresh reaches every tab, not just the left panel', () => {
  assert.match(read('live-ws.js'), /window\.PPApplyState\(s\)/);
  assert.match(read('live-data.js'), /window\.PPApplyState = function/);
});

test('refused rule changes and server errors reach the screen', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /case 'rules-error':/);
  assert.match(ws, /case 'error':/);
});

test('the top bar no longer always says NY LIVE', () => {
  assert.ok(!read('v2-shell.jsx').includes('IST<br/>NY LIVE'));
});

test('an old day is not called running', () => {
  assert.match(read('v2-journal.jsx'), /'Running day':'Last trading day'/);
});

test('placeholder partner cards never show on live data', () => {
  assert.match(read('TabMoney.jsx'), /PartnersShelf\(\)\{if\(window\.PP_LIVE\)return null/);
});

test('under V3 a client cannot write account history', () => {
  const i = SERVER.indexOf("case 'data-save':");
  assert.match(SERVER.slice(i, i + 420), /V3_PRIMARY && isSlotHistoryKey\(msg\.key\)/);
});

test('alerts stay readable after the toast fades', () => {
  assert.match(read('v2-shell.jsx'), /function ppAlertItems/);
});

test('the break timer reads the rules, not a fixed 15', () => {
  assert.match(read('v2-left.jsx'), /function ppBreakLeft[\s\S]*cooldownMinutes/);
});

test('a reply can be stopped, and the server is told', () => {
  assert.match(read('live-ws.js'), /type: 'cancel-request', reqId: id/);
  assert.match(read('v3-chat.jsx'), /PPLiveChatCancel/);
});
