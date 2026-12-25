'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { railState } = require('../renderer/design/ui_kits/payoutpartner/rail-state.js');

const base = { inTrade: null, tradesToday: 2, maxTrades: 5, breakLeftSec: 0, checklistNeeded: false, atLevel: null, dayPnl: 50 };

test('flat with nothing pending is READY, with the count and the day', () => {
  const r = railState(base);
  assert.equal(r.state, 'READY');
  assert.equal(r.tone, 'green');
  assert.match(r.text, /No open trade · 2 of 5 trades · day \+\$50/);
});

test('the day limit reached is DONE and names Pattern 2', () => {
  const r = railState({ ...base, tradesToday: 5 });
  assert.equal(r.state, 'DONE');
  assert.equal(r.tone, 'red');
  assert.match(r.text, /5 of 5 trades/);
  assert.match(r.text, /Pattern 2 starts with trade 6/);
});

test('already past the day limit says you are in Pattern 2, not that it starts later', () => {
  const r = railState({ ...base, tradesToday: 7 });
  assert.equal(r.state, 'DONE');
  assert.match(r.text, /7 of 5 trades: 2 past your day limit\. This is Pattern 2/);
  assert.doesNotMatch(r.text, /starts with trade/);
});

test('a trade beats everything, and a trade past the limit says so', () => {
  const t = { side: 'LONG', qty: 1, sym: 'MGCZ6', unreal: 35, since: '3 min of 25' };
  const r = railState({ ...base, inTrade: t, hasStop: true, tradesToday: 5, checklistNeeded: true });
  assert.equal(r.state, 'IN_TRADE');
  assert.match(r.text, /Long 1 MGC · \+\$35 · 3 min of 25/);
  assert.match(r.text, /over your day limit/);
  const noStop = railState({ ...base, inTrade: t, hasStop: false });
  assert.match(noStop.text, /no stop on the account/);
  assert.equal(noStop.tone, 'amber');
});

test('the break after a close comes before the checklist, with the time left and what to do', () => {
  const r = railState({ ...base, breakLeftSec: 702, lastPnl: 53, checklistNeeded: true });
  assert.equal(r.state, 'BREAK');
  assert.match(r.text, /Closed \+\$53 · 11:42 left · re-read 4H and your level/);
});

test('the second loss of the day is said on the break, and no loss rule is invented', () => {
  const r = railState({ ...base, breakLeftSec: 300, lastPnl: -40, lossesToday: 2 });
  assert.match(r.text, /2nd loss today\./);
  assert.doesNotMatch(r.text, /2 losses = done/);
  assert.doesNotMatch(railState({ ...base, breakLeftSec: 300, lastPnl: 40, lossesToday: 2 }).text, /2nd loss/);
});

test('the checklist comes before levels, and opens the checklist', () => {
  const r = railState({ ...base, checklistNeeded: true, atLevel: { label: 'PDH', price: 28867.25 } });
  assert.equal(r.state, 'CHECK');
  assert.equal(r.action, 'checklist');
});

test('at a level says what to wait for', () => {
  const r = railState({ ...base, atLevel: { label: 'PDH', price: 28867.25 } });
  assert.equal(r.state, 'AT_LEVEL');
  assert.match(r.text, /At PDH 28867\.25 · wait for the 15M reaction \(step 3\)/);
  assert.equal(r.action, 'levels');
});

test('no trades yet reads as a fresh start, and losses show as minus', () => {
  assert.match(railState({ ...base, tradesToday: 0, dayPnl: 0 }).text, /No open trade · 0 of 5 trades/);
  assert.match(railState({ ...base, dayPnl: -120.4 }).text, /day −\$120/);
});

// Screen wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
test('the Status Rail replaces the level line, the trade strip and the checklist banner in the live page', () => {
  const html = fs.readFileSync(path.join(UI, 'Workspace live.html'), 'utf8');
  assert.match(html, /<PPStatusRail /);
  assert.match(html, /src="rail-state\.js"/);
  assert.doesNotMatch(html, /<PPLevelLine\/>/);
  assert.doesNotMatch(html, /LIVE\?<V2InTrade t=/);
  assert.doesNotMatch(html, /<PPChecklistBanner /);
  assert.match(html, /<V2Alarms /, 'the safety alarms stay, as one alert line (alert-priority.js)');
});
