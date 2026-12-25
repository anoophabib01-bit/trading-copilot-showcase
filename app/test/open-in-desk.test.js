'use strict';
// One brain, Phase F (2026-11-26): "Open in desk" on a web board card opens the desk on that account. The web app opens
// the desk at .../Workspace%20live.html?token=<t>&account=<platform account name>; the front door keeps `account` when
// it strips the token (cloud/desk/proxy.test.js), and the page asks the server to open that account's card. An unknown
// account or one of the other market is ignored silently, and the desk never changes market.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const O = require('../open-in-desk');

const CFG = {
  activeSlotId: 's1',
  nt8Account: 'Sim101',
  acctSlots: [
    { id: 's1', name: 'Practice', brokerAccount: 'Sim101' },
    { id: 's2', name: 'Lucid 25K', brokerAccount: 'LFE02565903500001' },
    { id: 's3', name: 'Old Apex', brokerAccount: 'APEX-OLD', retired: true },
    { id: 's4', name: 'No account yet' },
  ],
};

test('a card of this desk whose platform account is the one asked for: switch to it', () => {
  assert.deepStrictEqual(O.pick(CFG, 'LFE02565903500001', 'futures'), { slotId: 's2' });
  assert.deepStrictEqual(O.pick(CFG, '  LFE02565903500001 ', 'futures'), { slotId: 's2' }, 'spaces around the name are not part of it');
});

test('nothing to do, said to nobody: already open, unknown, breached, empty, too long', () => {
  assert.deepStrictEqual(O.pick(CFG, 'Sim101', 'futures'), { none: 'already' });
  assert.deepStrictEqual(O.pick({ ...CFG, activeSlotId: 's4', nt8Account: 'Sim101' }, 'Sim101', 'futures'), { slotId: 's1' }, 'reading it without its card: open the card');
  assert.deepStrictEqual(O.pick({ activeSlotId: null, nt8Account: 'Sim102', acctSlots: [] }, 'Sim102', 'futures'), { none: 'already' }, 'no cards, but the desk already reads it');
  assert.deepStrictEqual(O.pick(CFG, 'APEX-9', 'futures'), { none: 'unknown' });
  assert.deepStrictEqual(O.pick(CFG, 'APEX-OLD', 'futures'), { none: 'unknown' }, 'a breached card is not opened from a link');
  for (const bad of ['', '   ', null, undefined, 42, 'x'.repeat(81)]) assert.deepStrictEqual(O.pick(CFG, bad, 'futures'), { none: 'empty' }, String(bad));
  assert.deepStrictEqual(O.pick(null, 'Sim101', 'futures'), { none: 'unknown' });
});

test('never another market: a MetaTrader 5 account on a futures desk, or a NinjaTrader 8 account on a forex desk, is ignored', () => {
  const fx = { activeSlotId: 'f1', acctSlots: [{ id: 'f1', brokerAccount: '53089657@ICMarketsSC-Demo' }, { id: 'f2', brokerAccount: '1515300855@FTMO-Demo' }] };
  assert.deepStrictEqual(O.pick(fx, '1515300855@FTMO-Demo', 'forex'), { slotId: 'f2' });
  assert.deepStrictEqual(O.pick(fx, 'LFE02565903500001', 'forex'), { none: 'other-market' });
  assert.deepStrictEqual(O.pick({ ...CFG, acctSlots: [...CFG.acctSlots, { id: 'x', brokerAccount: '1515300855@FTMO-Demo' }] }, '1515300855@FTMO-Demo', 'futures'), { none: 'other-market' });
});

test('wiring: the page asks once per load (the address loses `account` first), the server switches like a card press, never forced', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
  const ws = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js');
  assert.match(ws, /var acct = q\.get\('account'\); if \(!acct \|\| window\.__ppOpenAsked\) return; window\.__ppOpenAsked = true;/);
  assert.match(ws, /q\.delete\('account'\);\n\s+try \{ history\.replaceState\(/);
  assert.match(ws, /request\(\{ type: 'open-account', account: acct \}\)\.then\(function \(r\) \{\n\s+if \(r && r\.switched\) location\.reload\(\);/);
  assert.match(ws, /else if \(r && r\.needsConfirm\) thread\(\{ id: 'open-acct-' \+ Date\.now\(\), title: r\.message \+ ' Switch from its card if you still want to\.', tone: 'warn' \}\);/);
  const server = read('server.js');
  assert.match(server, /case 'open-account': \{\n\s+const p = require\('\.\/open-in-desk'\)\.pick\(loadConfig\(\) \|\| \{\}, msg\.account, marketProfile\.profile\(\)\.market\);/);
  assert.match(server, /const res = switchActiveCard\(p\.slotId, \{ force: false \}\);/, 'an open position on another account is never left unwatched by a link');
});
