'use strict';
// The left panel's order (fixed since 2026-11-20), its CSV upload and the short last-exit block.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('../renderer/design/vendor/babel.min.js');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v2-left.jsx'), 'utf8');

function load(saved) {
  const store = { 'pp.left.order': saved };
  const ctx = { React: { createElement: () => null }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(babel.transform(SRC, { presets: ['react'] }).code, ctx);
  return ctx;
}

test('with nothing saved the panel shows the default order', () => {
  assert.deepEqual([...load(undefined).ppLeftOrder()], ['mode', 'cushion', 'exit', 'today', 'payout', 'account', 'news']);
});

// 2026-11-20 Anoop: "keep the current left pane arrangement default", so Arrange went. 2026-11-26 he asked for it
// back: "i want the rearrange the left panel option to be there and i will change the default left panel again".
test('a saved order is used again, and Arrange is back on the panel', () => {
  assert.deepEqual([...load(JSON.stringify(['news', 'cushion', 'mode'])).ppLeftOrder()],
    ['news', 'cushion', 'mode', 'exit', 'today', 'payout', 'account'], 'saved first, then the rest in default order');
  assert.ok(SRC.includes('Arrange this panel'));
  assert.ok(SRC.includes("localStorage.setItem('pp.left.order'"));
});

// A saved order is the trader's, not a contract: it may be stale, hand-edited or from an older desk. It must never
// hide a section or crash the panel, because the left panel is where the loss limit lives.
test('a saved order is never trusted blindly', () => {
  const D = ['mode', 'cushion', 'exit', 'today', 'payout', 'account', 'news'];
  assert.deepEqual([...load(JSON.stringify(['news'])).ppLeftOrder()].slice().sort(), D.slice().sort(),
    'a short order still shows every section');
  assert.deepEqual([...load(JSON.stringify(['news', 'news', 'news'])).ppLeftOrder()].slice().sort(), D.slice().sort(),
    'repeats are dropped');
  assert.deepEqual([...load(JSON.stringify(['gone', 'news'])).ppLeftOrder()][0], 'news',
    'a section that no longer exists is dropped, not rendered');
  for (const bad of [undefined, 'not json', '{}', 'null', '[]', '"news"']) {
    const got = [...load(bad).ppLeftOrder()].slice().sort();
    assert.deepEqual(got, D.slice().sort(), 'bad store (' + String(bad) + ') falls back to every section');
  }
});

test('every section renders, and the day actions stay at the bottom', () => {
  assert.match(SRC, /\{order\.map\(k=>SEC\[k\]==null\?null:/);
  assert.ok(SRC.indexOf('{order.map(k=>SEC[k]') < SRC.indexOf('data-tour="end"'));
  for (const k of ['mode', 'cushion', 'exit', 'today', 'payout', 'account', 'news']) assert.ok(SRC.includes('    ' + k + ':<>'), k);
  assert.ok(SRC.indexOf('const csvRef=') < SRC.indexOf('if(hidden) return null;'), 'hooks before the early return');
});

test('the panel uploads a broker CSV through the same import as the Journal', () => {
  assert.match(SRC, /type="file" accept="\.csv,text\/csv"/);
  assert.match(SRC, /window\.PPLiveAct\.csvImport\(t\)/);
  assert.match(SRC, /⬆ Upload trades \(CSV\)/);
});

test('since your last exit is the short form: instrument, side, price, when and P&L', () => {
  assert.match(SRC, /X\.root\?<>/);
  assert.match(SRC, /X\.sameDay&&X\.money&&/);
});

// 2026-11-20 Anoop: the bottom status line repeated Today and printed the size cap against a hard-coded 6. Removed.
test('the bottom status line is gone', () => {
  assert.ok(!SRC.includes('    status:<>'));
  assert.ok(!SRC.includes("+'/6'"));
});

// 2026-11-26 (Anoop: "the End session has any importance can we remove it ?"). Since Phase G the closing bell writes
// the same review by itself (jessi-moments OC2) once the trader is flat, at the day stop or at a bank, so the big
// accent button was a second way to do what already happens. It is gone; pulling the review EARLY stays, as a link.
test('End session is gone; Review my day keeps the one thing it still did', () => {
  assert.ok(!/>■ End session<\/button>/.test(SRC), 'no button called End session');
  assert.ok(!/<button[^>]*>[^<]*End session[^<]*<\/button>/.test(SRC), 'and no other control named it either');
  assert.ok(SRC.includes('✎ Review my day'), 'the early review survives');
  assert.match(SRC, /onClick=\{onEndSession\}/, 'on the same handler, so the server side is unchanged');
  assert.ok(!/onClick=\{onEndSession\}[^>]*background:'var\(--accent\)'/.test(SRC), 'a quiet link, not the accent button');
  assert.ok(SRC.includes('End day &amp; save snapshot'), 'End day & save snapshot is untouched');
});

test('Arrange moves a section and remembers it, and Reset puts it back', () => {
  assert.match(SRC, /const moveSec=\(i,d\)=>/);
  assert.match(SRC, /ppLeftSave\(n\);/, 'a move is saved at once');
  assert.match(SRC, /const resetSecs=\(\)=>\{ppLeftReset\(\);/);
  assert.match(SRC, /aria-label=\{'Move '\+\(PP_LEFT_NAMES\[k\]\|\|k\)\+' up'\}/, 'the arrows are named for a screen reader');
  assert.ok(SRC.indexOf('arranging&&') > 0, 'the rows show only while arranging');
});
