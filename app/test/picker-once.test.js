// Account picker once per trading day (Anoop, R7 2026-11-23): "after i go to today and come back to desk it again
// asked me to choose account. ask only once per day when user starts."
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('../renderer/design/ui_kits/payoutpartner/picker-once.js');

const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const at = (iso) => Date.parse(iso);

test('the trading day rolls at 18:00 New York, not at midnight', () => {
  assert.equal(P.tradingDay(at('2026-11-23T22:59:00Z')), '2026-11-23'); // 17:59 New York (EST)
  assert.equal(P.tradingDay(at('2026-11-23T23:00:00Z')), '2026-11-24'); // 18:00 New York
  assert.equal(P.tradingDay(at('2026-11-23T07:00:00Z')), '2026-11-23'); // Monday 12:30 IST
});

test('asks on the first load of the trading day, then not again that day', () => {
  const s = mem();
  assert.equal(P.firstToday(at('2026-11-23T07:00:00Z'), s), true);
  assert.equal(P.firstToday(at('2026-11-23T07:30:00Z'), s), false); // back from Today
  assert.equal(P.firstToday(at('2026-11-23T22:59:00Z'), s), false);
});

test('asks again once the next trading day starts', () => {
  const s = mem();
  P.firstToday(at('2026-11-23T07:00:00Z'), s);
  assert.equal(P.firstToday(at('2026-11-23T23:00:00Z'), s), true);
  assert.equal(P.firstToday(at('2026-11-23T23:05:00Z'), s), false);
});

test('no usable storage: asks every load, as before (never hides the picker by accident)', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(P.firstToday(at('2026-11-23T07:00:00Z'), broken), true);
  assert.equal(P.firstToday(at('2026-11-23T07:30:00Z'), broken), true);
});

test('the page loads picker-once.js and opens the picker on load only when firstToday() says so', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('<script src="picker-once.js"></script>') > 0);
  assert.match(html, /React\.useState\(\(\)=>!q\.has\('embed'\)&&!q\.has\('tour'\)&&\(!window\.PPPickerOnce\|\|window\.PPPickerOnce\.firstToday\(\)\)\)/);
  assert.match(html, /onAccount=\{\(\)=>setPicker\(true\)\}/); // still one tap away from the top bar
});
