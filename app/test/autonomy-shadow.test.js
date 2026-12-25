'use strict';
// ── autonomy-shadow.js: the extraction's contract ───────────────────────────
//
// 260 lines left server.js on 2026-10-02 (P5a). The move was proven
// byte-identical, so these tests do not re-test the recording logic — that is
// covered by autonomy-store/autonomy-modes tests. They pin what the EXTRACTION
// introduced, and one thing it must never lose.
//
// THE ONE THAT COULD COST REAL MONEY: DATA_DIR is a getter. It is reassigned at
// startup when the data directory is resolved, so a plain property would
// snapshot the FALLBACK directory. Nothing would error. The autonomy ledger
// would be written somewhere nobody reads, and the promotion ladder — the thing
// that decides whether a playbook has earned the right to place real orders —
// would then be judged on an empty or partial record while every surface showed
// green. "Armed on evidence" is only true if the evidence lands where the gate
// looks.
//
// Same class as the 2026-10-01 crash in this file: a value read too early. That
// one was loud (no HTTP listener). This one would be silent, which is worse.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const mod = require('../autonomy-shadow.js');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'autonomy-shadow.js'), 'utf8');

const EXPORTS = ['autonomyEnabled', 'shadowActive', 'currentAutonomyMode', 'autonomySilent',
                 'shadowMarketContext', 'shadowConfirmReasons', 'shadowRecordMachineOrder',
                 'shadowRecordHumanTrade'];

const INJECTED = ['getActiveRules', 'tradingDayStampIST', 'computeNewsStatus',
                  'requireContractSpec', 'writeLiveTradeToDayRecord', 'DATA_DIR',
                  'chartSymbolCache', 'barCache', 'po3TrendCache'];

function harness(over) {
  const state = { dataDir: '/tmp/first', symbol: { symbol: 'MNQ1!', at: 0 }, rules: {} };
  const api = mod.create(Object.assign({
    getActiveRules: () => state.rules,
    tradingDayStampIST: () => '2026-10-02',
    computeNewsStatus: () => ({ status: 'clear' }),
    requireContractSpec: () => ({ pointValue: 2 }),
    barCache: { get: () => null },
    po3TrendCache: {},
    get writeLiveTradeToDayRecord() { return () => {}; },
    get DATA_DIR() { return state.dataDir; },
    get chartSymbolCache() { return state.symbol; },
  }, over || {}));
  return { api, state };
}

test('create() exposes exactly the eight names server.js re-binds', () => {
  const { api } = harness();
  assert.deepStrictEqual(Object.keys(api).sort(), [...EXPORTS].sort());
});

test('the kill switch travels with the things it kills, and fails CLOSED', () => {
  // autonomyEnabled() is checked first by every recorder. It lives in this module
  // rather than back in server.js on purpose: a kill switch in a different file
  // from the things it kills is one someone forgets to check.
  const { api, state } = harness();
  state.rules = {};
  assert.strictEqual(api.autonomyEnabled(), false, 'absent flag must read as OFF');
  state.rules = { autonomyEnabled: 'yes' };
  assert.strictEqual(api.autonomyEnabled(), false, 'only a real true counts');
  state.rules = { autonomyEnabled: true };
  assert.strictEqual(api.autonomyEnabled(), true);

  const thrower = harness({ getActiveRules: () => { throw new Error('rules unreadable'); } });
  assert.strictEqual(thrower.api.autonomyEnabled(), false,
    'an unreadable rules file must disable autonomy, never enable it');
});

test('nothing is active while the kill switch is off', () => {
  const { api, state } = harness();
  state.rules = { autonomyEnabled: false };
  assert.strictEqual(api.shadowActive(), false);
  state.rules = { autonomyEnabled: true, autonomyModes: { assist: { enabled: true } } };
  assert.strictEqual(typeof api.shadowActive(), 'boolean');
});

test('currentAutonomyMode can never return an unattended mode', () => {
  // The 2026-10-01 ASSIST merge removed CONTROL by construction. This module is
  // one of the places a legacy persisted value could reintroduce it.
  const { api, state } = harness();
  for (const legacy of ['control', 'live', 'shadow', 'junk', '', null, undefined]) {
    state.rules = { autonomyEnabled: true, autonomyModes: { assist: { enabled: true } }, _mode: legacy };
    const m = api.currentAutonomyMode();
    assert.ok(m === 'off' || m === 'assist', 'got "' + m + '" for legacy value ' + JSON.stringify(legacy));
  }
});

test('DATA_DIR is read LIVE — a snapshot would write the ledger to the wrong place', () => {
  // This is the assertion the module exists to protect. If create() captured
  // DATA_DIR, the autonomy record would land in the fallback directory and the
  // promotion gate would read an incomplete ledger with nothing reporting a fault.
  const { state } = harness();
  let seen = null;
  const probe = mod.create({
    getActiveRules: () => ({ autonomyEnabled: true }),
    tradingDayStampIST: () => '2026-10-02',
    computeNewsStatus: () => ({}),
    requireContractSpec: () => ({ pointValue: 2 }),
    barCache: { get: () => null },
    po3TrendCache: {},
    get writeLiveTradeToDayRecord() { return () => {}; },
    get DATA_DIR() { seen = state.dataDir; return state.dataDir; },
    get chartSymbolCache() { return state.symbol; },
  });
  state.dataDir = '/tmp/resolved-later';
  try { probe.shadowRecordHumanTrade({ pnl: -100 }, null, '2026-10-02', []); } catch (e) { /* store write may fail; the read is the point */ }
  assert.strictEqual(seen, '/tmp/resolved-later',
    'DATA_DIR must be read at call time, not captured when the module was created');
});

test('no injected dependency was left bare in the moved code', () => {
  const code = SRC.split('\n').filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l)).join('\n');
  const bare = [];
  for (const id of INJECTED) {
    const re = new RegExp('(^|[^.\\w$])' + id + '([^\\w$]|$)');
    for (const line of code.split('\n')) {
      if (!re.test(line)) continue;
      if (line.includes('deps.' + id)) continue;
      bare.push(id + '  ->  ' + line.trim().slice(0, 90));
    }
  }
  assert.deepStrictEqual(bare, [], 'these are not defined here and must come off deps');
});

test('server.js passes DATA_DIR and chartSymbolCache as GETTERS', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const i = server.indexOf("require('./autonomy-shadow').create({");
  assert.ok(i > 0, 'server.js must create the module');
  const call = server.slice(i, i + 900);
  assert.match(call, /get DATA_DIR\(\)\s*\{\s*return DATA_DIR;/,
    'DATA_DIR must be a getter — a snapshot writes the autonomy ledger to the ' +
    'fallback directory and the promotion gate then reads an incomplete record');
  assert.match(call, /get chartSymbolCache\(\)\s*\{\s*return chartSymbolCache;/,
    'chartSymbolCache is reassigned on every symbol read');
});

test('all eight names are re-bound in server.js so existing call sites are untouched', () => {
  // 34 call sites outside the moved region. Re-binding the names locally is what
  // makes this a move rather than a 34-site edit.
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const name of EXPORTS) {
    assert.ok(
      server.includes('const ' + name + ' = autonomyShadow.' + name + ';'),
      name + ' must be re-bound from the module, or its call sites break'
    );
  }
});
