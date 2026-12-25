'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ul = require('../user-levels');

test('levels are kept per instrument, and adding the same price again renames it instead of doubling', () => {
  let s = {};
  s = ul.add(s, 'MNQ', { price: 28150, name: '1H OB' }).store;
  s = ul.add(s, 'MGC', { price: 3950, name: 'gold shelf' }).store;
  s = ul.add(s, 'MNQ', { price: 28150, name: '1H order block' }).store;
  assert.equal(ul.forRoot(s, 'MNQ').length, 1);
  assert.equal(ul.forRoot(s, 'MNQ')[0].name, '1H order block');
  assert.equal(ul.forRoot(s, 'MGC')[0].price, 3950);
});

test('a bad price or an empty name is refused with a reason', () => {
  assert.match(ul.add({}, 'MNQ', { price: 'abc', name: 'x' }).error, /price/i);
  assert.match(ul.add({}, 'MNQ', { price: -5, name: 'x' }).error, /price/i);
  const r = ul.add({}, 'MNQ', { price: 28150, name: '' });
  assert.equal(ul.forRoot(r.store, 'MNQ')[0].name, 'My level', 'a missing name gets a plain default');
});

test('remove by price or by id, and say when nothing matched', () => {
  let s = ul.add({}, 'MNQ', { price: 28150, name: 'A' }).store;
  s = ul.add(s, 'MNQ', { price: 28300, name: 'B' }).store;
  const id = ul.forRoot(s, 'MNQ').find((l) => l.name === 'B').id;
  s = ul.remove(s, 'MNQ', { id }).store;
  s = ul.remove(s, 'MNQ', { price: 28150 }).store;
  assert.equal(ul.forRoot(s, 'MNQ').length, 0);
  assert.equal(ul.remove(s, 'MNQ', { price: 1 }).removed, 0);
});

test('chat commands are understood, and other questions are left alone', () => {
  assert.deepEqual(ul.parseChat('watch 28150 as 1H order block'), { op: 'add', price: 28150, name: '1H order block', removeWhenBroken: false });
  assert.deepEqual(ul.parseChat('add level 28,150.25 1H OB until broken'), { op: 'add', price: 28150.25, name: '1H OB', removeWhenBroken: true });
  assert.deepEqual(ul.parseChat('remove 28150'), { op: 'remove', price: 28150 });
  assert.deepEqual(ul.parseChat('show my levels'), { op: 'list' });
  assert.equal(ul.parseChat('should I go long at 28150?'), null);
  assert.equal(ul.parseChat('what is my day stop'), null);
});

test('a pasted list adds every level it can read', () => {
  const got = ul.parsePaste('MNQ levels: PWH 30180, 1H OB 28150, demand zone 28,020.5\n28400 round number');
  assert.deepEqual(got.map((l) => [l.name, l.price]), [['PWH', 30180], ['1H OB', 28150], ['demand zone', 28020.5], ['round number', 28400]]);
});

test('levels marked "remove when broken" go once a watch says they broke', () => {
  let s = ul.add({}, 'MNQ', { price: 28150, name: 'A', removeWhenBroken: true }).store;
  s = ul.add(s, 'MNQ', { price: 28300, name: 'B' }).store;
  const ids = ul.forRoot(s, 'MNQ').map((l) => l.id);
  const out = ul.pruneBroken(s, 'MNQ', [{ key: 'u:' + ids[0], status: 'broken' }, { key: 'u:' + ids[1], status: 'broken' }]);
  assert.deepEqual(ul.forRoot(out.store, 'MNQ').map((l) => l.name), ['B'], 'B stays: it was not set to go when broken');
  assert.equal(out.removed.length, 1);
});

test('as watch levels they carry their own key and are marked as yours', () => {
  const s = ul.add({}, 'MNQ', { price: 28150, name: '1H OB' }).store;
  const w = ul.asWatchLevels(s, 'MNQ');
  assert.equal(w[0].label, '1H OB');
  assert.equal(w[0].mine, true);
  assert.match(w[0].key, /^u:/);
});

// Server wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
test('your levels are saved in the account folder and watched with the built-in ones', () => {
  const fn = SRC.slice(SRC.indexOf('async function runLevelWatch'), SRC.indexOf('function startLevelWatch'));
  assert.match(fn, /dataLoad\('user_levels__' \+ slot\)/);
  // X10 (2026-11-18): the trader's levels now go into `extra` (with today's last exit) and are watched on BOTH paths:
  // the local bars path and the cloud desk's Connector levels result. The old pin looked for the inline concat.
  assert.match(fn, /const extra = userLevels\.asWatchLevels\(store, root\);/);
  assert.match(fn, /levelWatch\.buildLevels\(inp\.key, inp\.m15\)\.concat\(extra\)/);
  assert.match(fn, /connectorResults\.levelsFromResult\(res\.data, extra,/);
  assert.match(fn, /userLevels\.pruneBroken/);
  assert.match(SRC, /case 'user-levels-add':/);
});
test('chat level commands are handled by the app before any AI', () => {
  const at = SRC.indexOf('function replySupportIfAsked');
  const fn = SRC.slice(at, SRC.indexOf('\n}', at));
  assert.match(fn, /userLevels\.parseChat\(lastUserText\(msg\)\)/);
});
test('the at-level card names a level as yours', () => {
  assert.match(require('../level-watch').atLevelText({ label: '1H OB', price: 28150, side: 'below', mine: true }, {}), /At your 1H OB 28150/);
});
test('the Levels ladder sits on Overview and Today, with add, paste and remove', () => {
  const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
  const tabs = fs.readFileSync(path.join(UI, 'v2-tabs.jsx'), 'utf8');
  assert.equal((tabs.match(/<PPLevelsLadder\/>/g) || []).length, 2);
  const jsx = fs.readFileSync(path.join(UI, 'v3-levels.jsx'), 'utf8');
  for (const s of ['function PPLevelsLadder', 'Paste a list', 'remove when broken', 'removeUserLevel(', 'Copy all']) assert.ok(jsx.includes(s), s);
});
