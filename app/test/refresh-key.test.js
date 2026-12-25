// node --test test/refresh-key.test.js
// Step 3 of the post-soak plan (2026-11-20): stop re-downloading the whole desk state on every poll of an open
// trade. Measured live against the real broker stream: 6 messages a minute, 6 full reloads of a 159 KB state.
// refresh-key.js has the full story.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8').replace(/\r\n/g, '\n');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const { stateKey } = require(path.join(UI, 'refresh-key.js'));

// One minute of a held trade, shaped like the real messages captured 2026-11-20: total P&L moves every poll,
// realised P&L and the trade count do not, and there is no top-level balance on the legacy message.
const heldTrade = Array.from({ length: 6 }, (_, i) => ({ connected: true, dayPnl: -6600 + i * 13, dayPnlRealized: 0, tradeCount: 0 }));
const reloads = (msgs, key) => { let last = null, n = 0; for (const m of msgs) { const k = key(m); if (k !== last) { n += 1; last = k; } } return n; };

test('the old key reloaded the whole state on every poll of an open trade', () => {
  const legacy = (m) => [m.balance, m.dayPnl, m.tradesToday].join('|');
  assert.equal(reloads(heldTrade, legacy), 6, 'reproduces the measured storm: 6 of 6');
});

test('the new key reads the state once and then holds for the whole of a held trade', () => {
  assert.equal(reloads(heldTrade, stateKey), 1);
});

test('a closed trade still reloads — the journal, the day and the guards are built from it', () => {
  const closed = heldTrade.concat([{ connected: true, dayPnl: -6584, dayPnlRealized: -6584, tradeCount: 1 }]);
  assert.equal(reloads(closed, stateKey), 2);
});

test('a partial exit reloads even when the trade count has not moved', () => {
  // Scaling out realises P&L before the round trip completes.
  const scaled = heldTrade.concat([{ connected: true, dayPnl: -6590, dayPnlRealized: -3300, tradeCount: 0 }]);
  assert.equal(reloads(scaled, stateKey), 2);
});

test('the feed dropping and coming back reloads, so a reconnect never shows a stale panel', () => {
  const blip = [heldTrade[0], { connected: false }, heldTrade[1]];
  assert.equal(reloads(blip, stateKey), 3);
});

test('float noise on realised P&L cannot bring the storm back', () => {
  const noisy = [0, 1e-11, -2e-12, 4e-10].map((r) => ({ connected: true, dayPnlRealized: r, tradeCount: 0 }));
  assert.equal(reloads(noisy, stateKey), 1);
});

test('a missing realised figure (the fold path) is a stable key, not a new one every poll', () => {
  const fold = Array.from({ length: 4 }, () => ({ connected: true, dayPnlRealized: null, tradeCount: 2 }));
  assert.equal(reloads(fold, stateKey), 1);
});

test('the screen loads the key before live-ws.js and uses it', () => {
  const html = read('Workspace live.html');
  const k = html.indexOf('<script src="refresh-key.js"></script>');
  assert.ok(k > 0, 'Workspace live.html loads refresh-key.js');
  assert.ok(k < html.indexOf('<script src="live-ws.js"></script>'), 'and loads it BEFORE live-ws.js');
  const ws = read('live-ws.js');
  assert.match(ws, /window\.PPRefreshKey\.stateKey\(m\)/);
});

test('the live balance is applied straight from the broker message, and only when it changed', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /typeof m\.balance === 'number' && m\.balance !== lastLiveBalance/);
  assert.match(ws, /u\.setAcct\(\{ balance: m\.balance \}\)/, 'a balance-only update; the card merges it');
  assert.match(read('Workspace live.html'), /setAcct:x=>\{setAcct\(a=>\(\{\.\.\.a,\.\.\.x\}\)\)/, 'the card MERGES, so a partial update cannot wipe the floor or target');
});

test('the server puts the trusted display balance on every successful broker message', () => {
  const at = SERVER.indexOf("type: 'tv-broker-account',\n      success: true,");
  assert.ok(at > 0, 'found the success broadcast');
  assert.match(SERVER.slice(at, at + 900), /balance: ppDisplayBrokerBalance\(\),/);
});

test('futures stays on net liquidation, so room to floor shrinks with an open loss', () => {
  // Considered and rejected 2026-11-20: switching futures to cash would show full room during a losing trade.
  // The floor is end-of-day trailing from closed days; the balance must carry the open loss or the screen shows
  // room the trader does not have. Pinned here so the decision is not quietly reversed.
  const mp = fs.readFileSync(path.join(__dirname, '..', 'market-profile.js'), 'utf8');
  assert.match(mp, /firmCategory: 'futures',[\s\S]{0,400}balanceFrom: 'netliq',/);
});
