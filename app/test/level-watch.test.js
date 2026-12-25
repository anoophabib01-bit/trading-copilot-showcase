'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lw = require('../level-watch');

// 15-minute bars for one CME day: 2026-11-03 starts 18:00 ET on 11-02 = 23:00 UTC.
const DAY0 = Date.UTC(2026, 10, 2, 23, 0) / 1000;
const bar = (i, o, h, l, c) => ({ time: DAY0 + i * 900, open: o, high: h, low: l, close: c });
const levels = [
  { key: 'pdh', label: 'PDH', price: 110 },
  { key: 'pdl', label: 'PDL', price: 90 },
  { key: 'pwh', label: 'PWH', price: 120 },
];

test('the nearest live level above and below, with points and dollars per contract', () => {
  const m15 = [bar(0, 100, 101, 99, 100), bar(1, 100, 102, 99, 101), bar(2, 101, 102, 100, 101)];
  const w = lw.watch({ levels, m15, last: 101, band: 1, pointValue: 2 });
  assert.equal(w.above.label, 'PDH');
  assert.equal(w.above.dist, 9);
  assert.equal(w.above.usd, 18);
  assert.equal(w.below.label, 'PDL');
  assert.equal(w.at, null);
});

test('a 15-minute close through a level breaks it, and broken levels drop out', () => {
  const m15 = [bar(0, 100, 105, 99, 104), bar(1, 104, 112, 103, 111), bar(2, 111, 113, 110, 112), bar(3, 112, 113, 111, 112)];
  const w = lw.watch({ levels, m15, last: 112, band: 1, pointValue: 2 });
  assert.equal(w.levels.find((l) => l.key === 'pdh').status, 'broken');
  assert.equal(w.above.label, 'PWH', 'PDH is broken, so the next level up is PWH');
});

test('a touch without a close through is tested, and price within the band is at the level', () => {
  const m15 = [bar(0, 100, 105, 99, 104), bar(1, 104, 109.5, 103, 106), bar(2, 106, 110, 105, 109.5)];
  const w = lw.watch({ levels, m15, last: 109.5, band: 1, pointValue: 2 });
  assert.equal(w.levels.find((l) => l.key === 'pdh').status, 'tested');
  assert.equal(w.at.label, 'PDH');
});

test('the forming bar never breaks a level; only closed bars do', () => {
  const m15 = [bar(0, 100, 105, 99, 104), bar(1, 104, 112, 103, 111)];
  const w = lw.watch({ levels, m15, last: 111, band: 1, pointValue: 2 });
  assert.notEqual(w.levels.find((l) => l.key === 'pdh').status, 'broken');
});

test('levels are built from key levels plus the Asia and London ranges', () => {
  const key = { pdh: 110, pdl: 90, pwh: 120, pwl: 80, sessions: [{ name: '18:00-20:00 ET', high: 104, low: 98 }, { name: '20:00-00:00 ET', high: 106, low: 97 }] };
  // London: 03:00-08:00 ET on 11-03 = 08:00-13:00 UTC, which is 36 bars after 23:00 UTC.
  const m15 = [bar(0, 100, 101, 99, 100), bar(37, 100, 108, 95, 101), bar(40, 101, 103, 96, 102)];
  const list = lw.buildLevels(key, m15);
  const by = Object.fromEntries(list.map((l) => [l.key, l.price]));
  assert.equal(by.asiaHigh, 106);
  assert.equal(by.asiaLow, 97);
  assert.equal(by.londonHigh, 108);
  assert.equal(by.londonLow, 95);
  assert.equal(by.pwl, 80);
});

test('the at-level coaching names the framework steps and flags a trade against the 4H bias', () => {
  const t = lw.atLevelText({ label: 'PDH', price: 3981, side: 'above' }, { bias: 'bullish', root: 'MGC' });
  assert.match(t, /At PDH 3981/);
  assert.match(t, /step 2/);
  assert.match(t, /15M/);
  assert.match(t, /5M close/);
  assert.match(t, /short here is against/);
});

test('the copy line lists every live level for pasting into TradingView', () => {
  const w = lw.watch({ levels, m15: [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99, 100)], last: 100, band: 1, pointValue: 2 });
  assert.equal(lw.copyLine(w, 'MNQ'), 'MNQ levels: PWH 120, PDH 110, PDL 90');
});

// Server and screen wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
test('the server watches the traded instrument by name, in NinjaTrader mode only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function runLevelWatch'), src.indexOf('function startLevelWatch'));
  assert.match(fn, /if \(!NT8_MODE/);
  assert.match(fn, /mcpBridge\.getLevelWatchInput\(root\)/);
  assert.match(fn, /mcpBridge\.getBars\(root, '240', 5\)/, 'the 4H bias reads the same instrument');
  assert.doesNotMatch(fn, /callTool\('chart_set_symbol'|getFullBars\(/, 'never the shared chart');
  assert.match(src, /startLevelWatch\(\);/);
});
test('Chart tools are gone, and the level line and its card are on the screen', () => {
  for (const f of ['v2-shell.jsx', 'v2-tabs.jsx', 'v3-chat.jsx', 'v2-tour.jsx', 'Workspace live.html']) {
    assert.doesNotMatch(read(f), /CHART_TOOLS|chart-tools|Mark NY levels/, f);
  }
  assert.match(read('Workspace live.html'), /<PPStatusRail /, 'the levels show on the Status Rail');
  assert.match(read('Workspace live.html'), /src="v3-levels\.jsx"/);
  assert.match(read('live-ws.js'), /case 'level-card': thread\(\{ id: m\.id/);
  assert.match(read('v3-levels.jsx'), /Copy all/);
});
test('the Status Rail sits under the top bar, not above it', () => {
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('<PPStatusRail ') > html.indexOf('<V2TopBar '), 'after the top bar');
});
