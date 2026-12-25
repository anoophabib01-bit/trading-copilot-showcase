'use strict';
// server.js has no importable entry point, so the wiring is asserted on its
// source (same convention as bar-recorder-wiring.test.js). What matters here is
// that the NT8 feed cannot reach the TradingView poll or the order path.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startNt8Bridge } = require('../nt8-bridge-runner.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function bodyOf(signature) {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, signature);
  const next = src.slice(start + signature.length).search(/\n(async )?function /);
  return src.slice(start, start + signature.length + next);
}


function runner(over = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt8-runner-'));
  let state = { trusted: true, balance: 25000, realizedPnl: 10, positions: [], executions: [] };
  const logs = [];
  const r = startNt8Bridge({
    dataDir,
    token: 'tok',
    account: 'LUCID-SECRET-ID',
    getTvView: () => ({ positions: [], dayPnl: 10, balance: 25000, tradeCount: 0, fillIds: null }),
    log: (l) => logs.push(l),
    createFeed: () => ({ start() {}, stop() {}, getState: () => state }),
    intervalMs: 0,
    ...over,
  });
  return { r, dataDir, logs, setState: (s) => { state = { ...state, ...s }; } };
}

const rows = (dataDir) => {
  const dir = path.join(dataDir, 'nt8-parity');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n'));
};

test('the feed only starts behind the switch', () => {
  assert.ok(src.includes("process.env.NT8_BRIDGE_ENABLED === '1'"));
  const start = bodyOf('function startNt8BridgeFeed');
  assert.ok(start.indexOf("NT8_BRIDGE_ENABLED === '1'") < start.indexOf('startNt8Bridge('));
});

test('the TradingView poll never awaits the NT8 feed', () => {
  const poll = bodyOf('async function pollTVBrokerAccountInner');
  assert.ok(!/await[^;\n]*nt8/i.test(poll));
});

test('the capture in the poll is guarded', () => {
  const poll = bodyOf('async function pollTVBrokerAccountInner');
  const at = poll.indexOf('nt8LastTvPositions =');
  assert.notEqual(at, -1);
  assert.ok(poll.slice(Math.max(0, at - 20), at).includes('try {'));
});

test('without a token or account the runner does not start', () => {
  assert.equal(runner({ token: '' }).r, null);
  assert.equal(runner({ account: '' }).r, null);
});

test('matching feeds write nothing', () => {
  const { r, dataDir } = runner();
  r.tick(); r.tick();
  assert.deepEqual(rows(dataDir), []);
  assert.deepEqual(r.status().differencesToday, 0);
  assert.equal(r.status().trusted, true);
  r.stop();
});

test('a lasting difference is written once, without the account name', () => {
  const { r, dataDir, setState } = runner();
  setState({ balance: 25001 });
  r.tick(); r.tick(); r.tick();
  const written = rows(dataDir);
  assert.equal(written.length, 1);
  assert.equal(JSON.parse(written[0]).field, 'balance');
  assert.ok(!written[0].includes('LUCID'));
  assert.equal(r.status().differencesToday, 1);
  r.stop();
});

test('no TradingView reading yet means no comparison', () => {
  const { r, dataDir } = runner({ getTvView: () => null });
  r.tick(); r.tick();
  assert.deepEqual(rows(dataDir), []);
  r.stop();
});

test('a failing TradingView view is caught and logged', () => {
  const { r, logs } = runner({ getTvView: () => { throw new Error('boom'); } });
  assert.doesNotThrow(() => r.tick());
  assert.ok(logs.some((l) => l.includes('boom')));
  r.stop();
});

test('an unwritable parity folder does not throw', () => {
  const dataDir = path.join(os.tmpdir(), 'nt8-blocked-' + process.pid);
  fs.writeFileSync(dataDir, 'file in the way');
  const { r, setState } = runner({ dataDir });
  setState({ balance: 1 });
  assert.doesNotThrow(() => { r.tick(); r.tick(); });
  r.stop();
  fs.unlinkSync(dataDir);
});

const bridge = fs.readFileSync(path.join(__dirname, '..', '..', 'NT8_BRIDGE', 'ninjascript', 'NTBridge.cs'), 'utf8');

test('TradingView rows go through the shared normalizer', () => {
  assert.ok(bodyOf('async function pollTVBrokerAccountInner').includes('positions.map(positionEvents.normalizeRow)'));
  assert.deepEqual(require('../position-events.js').normalizeRow({ Symbol: 'MNQ1!', Side: 'Sell', Quantity: '-3' }), { symbol: 'MNQ1!', side: 'sell', qty: 3 });
});

test('the view sent to parity is realized P&L and refuses a stale capture', () => {
  const view = bodyOf('function nt8TvView');
  assert.ok(view.includes('nt8Parity.realizedDayPnl('));
  assert.ok(view.includes('nt8Parity.tvViewFresh('));
});

test('the snapshot covers only published events, so nothing stamped can be skipped', () => {
  const at = bridge.indexOf('private string SnapshotJson()');
  assert.ok(bridge.slice(at, at + 200).includes('long seq = hub.PublishedSeq;'));
  assert.ok(!bridge.includes('AssignedSeq'));
});

test('a quote subscription that fails frees its slot', () => {
  const at = bridge.indexOf('public bool TryRead(');
  const body = bridge.slice(at, bridge.indexOf('private void OnUpdate', at));
  assert.ok(body.includes('feeds.Remove(inst)'));
});

test('a queued quote subscription cannot attach after Stop', () => {
  const at = bridge.indexOf('public bool TryRead(');
  assert.ok(bridge.slice(at, bridge.indexOf('private void OnUpdate', at)).includes('if (stopped'));
});

test('bars requests are limited, so they cannot hold every server thread', () => {
  const at = bridge.indexOf('private string BarRowsJson(');
  assert.ok(bridge.includes('new SemaphoreSlim(2)'));
  assert.ok(bridge.slice(at, at + 900).includes('barsGate.Wait(0)'));
});

test('a late NT callback cannot re-subscribe after Stop', () => {
  const at = bridge.indexOf('private void Subscribe(Account a)');
  assert.ok(bridge.slice(at, at + 300).includes('if (stopped'));
});

test('status shows comparisons actually ran', () => {
  const { r } = runner();
  r.tick(); r.tick();
  const s = r.status();
  assert.equal(s.comparisons, 2);
  assert.equal(typeof s.lastCompareAt, 'string');
  assert.equal(s.skippedNoTvView, 0);
  r.stop();
});

test('status counts ticks skipped for lack of a TradingView reading', () => {
  const { r } = runner({ getTvView: () => null });
  r.tick();
  const s = r.status();
  assert.equal(s.comparisons, 0);
  assert.equal(s.skippedNoTvView, 1);
  assert.equal(s.lastCompareAt, null);
  r.stop();
});

test('the hidden watchdog runs from its own folder, not a fixed path', () => {
  const vbs = fs.readFileSync(path.join(__dirname, '..', 'watchdog-hidden.vbs'), 'utf8');
  assert.ok(vbs.includes('WScript.ScriptFullName'));
  assert.ok(!/G:\\?MNQ-CoPilot/.test(vbs.split('\n').filter((l) => !l.startsWith("'")).join('\n')));
});
