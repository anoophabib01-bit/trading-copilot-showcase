'use strict';
// Land where they left off (Anoop, 2026-11-19): "every time a user faces a power cut or restarts the desk they
// should land at the same page where they left off ... for the whole website and web app, and in future."
//
// A desk is open for hours. A power cut, a Windows restart, or a cloud desk sleeping and waking used to drop the
// trader back on chat whatever they had been working on. The web app's half is website/admin-src/app.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8').replace(/\r\n/g, '\n');
const lastPlace = require(path.join(UI, 'last-place.js'));

// A store that behaves like a browser's, so the ordering can be exercised rather than only read.
function withStore(initial, fn) {
  const data = Object.assign({}, initial);
  const real = global.localStorage;
  global.localStorage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
  try { return fn(data); } finally { if (real === undefined) delete global.localStorage; else global.localStorage = real; }
}
const known = (t) => ['chat', 'money', 'process', 'market'].includes(t);

test('no address, nothing remembered: the home screen', () => {
  withStore({}, () => assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'chat'));
});

test('the screen they were last on is where they come back', () => {
  withStore({ 'pp.lastPlace': 'money' }, () => {
    assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'money');
  });
});

test('an explicit ?tab= beats what was remembered', () => {
  // The "New window" button and any link Jessi sends carry ?tab=; asking for a screen must win over a memory.
  withStore({ 'pp.lastPlace': 'money' }, () => {
    assert.equal(lastPlace.openAt({ asked: 'process', home: 'chat', isKnown: known }), 'process');
  });
});

test('a screen that no longer exists is ignored, from either source', () => {
  withStore({ 'pp.lastPlace': 'a-tab-from-an-older-build' }, () => {
    assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'chat');
    assert.equal(lastPlace.openAt({ asked: 'nonsense', home: 'chat', isKnown: known }), 'chat');
  });
});

test('going back to the home screen is remembered too', () => {
  // Someone who deliberately returned to chat should land in chat, not on what they looked at before it.
  withStore({ 'pp.lastPlace': 'money' }, (data) => {
    lastPlace.remember('chat');
    assert.equal(data['pp.lastPlace'], 'chat');
    assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'chat');
  });
});

test('two desks remember separately', () => {
  // Futures and forex desks are different ports, so different origins — but the v3 workspace also passes its own
  // key, and a caller that asks for one must not read another's.
  withStore({ 'pp.lastPlace': 'money', 'pp.lastPlace.v3': 'market' }, () => {
    assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'money');
    assert.equal(lastPlace.openAt({ home: 'chat', key: 'pp.lastPlace.v3', isKnown: known }), 'market');
  });
});

test('a browser that refuses storage still opens the desk', () => {
  const real = global.localStorage;
  global.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  try {
    assert.equal(lastPlace.openAt({ home: 'chat', isKnown: known }), 'chat');
    assert.doesNotThrow(() => lastPlace.remember('money'));
  } finally { if (real === undefined) delete global.localStorage; else global.localStorage = real; }
});

test('both workspaces load the helper and use it for their opening screen', () => {
  for (const f of ['Workspace live.html', 'Workspace v3.html']) {
    const s = read(f);
    assert.match(s, /<script src="last-place\.js"><\/script>/, f + ' loads it');
    assert.match(s, /window\.PPLastPlace\.openAt\(\{asked:q\.get\('tab'\)/, f + ' opens where they left off');
    assert.match(s, /window\.PPLastPlace\.remember\(/, f + ' remembers every change');
  }
});
