'use strict';
// The 2026-10-19/20 overwrite of slot s4, replayed.
//
// Classic's endDay() rewrote meta__s4 without startedAt. slot-guard reads a
// missing startedAt as "brand new account" and pins it to whatever arrives
// next, so the history flush that followed landed another account's days in s4
// and passed the guard. Real record: 2 trades, -$24.85. On screen after: 312
// trades from four other accounts and a $50,100 floor.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const G = require('../slot-guard');

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
const END_DAY = APP.slice(APP.indexOf('async function endDay()'), APP.indexOf('async function closeAccountRecord'));

test('a meta write that omits startedAt keeps the one on disk', () => {
  const out = G.protectMeta({ startedAt: '2026-10-01', name: 'old' }, { name: 'new', lastEndDay: '2026-10-19' });
  assert.strictEqual(out.startedAt, '2026-10-01');
  assert.strictEqual(out.name, 'new', 'every other field is the writer\'s');
});

test('a meta write cannot move startedAt earlier', () => {
  assert.strictEqual(G.protectMeta({ startedAt: '2026-10-01' }, { startedAt: '2026-07-27' }).startedAt, '2026-10-01');
});

test('a new account with no meta yet takes the write as it is', () => {
  assert.deepStrictEqual(G.protectMeta(null, { name: 'x' }), { name: 'x' });
  assert.deepStrictEqual(G.protectMeta({}, { name: 'x', startedAt: '2026-11-01' }), { name: 'x', startedAt: '2026-11-01' });
});

test('non-object payloads pass through untouched', () => {
  assert.strictEqual(G.protectMeta({ startedAt: '2026-10-01' }, null), null);
});

test('REPLAY: the 19 Oct sequence is refused', () => {
  const onDisk = { slotId: 's4', name: 'compitation', startedAt: '2026-10-01' };
  const metaAfterEndDay = G.protectMeta(onDisk, { slotId: 's4', name: 'compitation', lastEndDay: '2026-10-19' });
  const foreignHistory = { '2026-09-07': [{ pnl: 122 }], '2026-09-25': [{ pnl: -300 }] };
  assert.strictEqual(G.guardWrite({ meta: metaAfterEndDay, payload: foreignHistory }).ok, false);
});

test('REPLAY: the same account\'s own later days still save', () => {
  const meta = G.protectMeta({ startedAt: '2026-10-01' }, { lastEndDay: '2026-10-19' });
  assert.strictEqual(G.guardWrite({ meta, payload: { '2026-10-01': [], '2026-10-19': [] } }).ok, true);
});

test('dataSave routes every meta write through protectMeta', () => {
  const fn = SERVER.slice(SERVER.indexOf('function dataSave(key, payload)'), SERVER.indexOf('// ── Review archive'));
  assert.match(fn, /acctKey\[1\] === 'meta'/);
  assert.match(fn, /slotGuard\.protectMeta\(/);
});

test('Classic endDay no longer flushes the three server-owned histories', () => {
  assert.ok(END_DAY.length > 500, 'endDay located');
  for (const k of ["'gr_history'", "'balance_ledger'", "'day_trades'"]) assert.ok(!END_DAY.includes('[' + k), k + ' must not be in the flush list');
});

test('Classic endDay merges meta over what is stored', () => {
  assert.match(END_DAY, /dataLoad\('meta__' \+ slot\.id\)/);
  assert.match(END_DAY, /Object\.assign\(\{\}, existingMeta/);
});
