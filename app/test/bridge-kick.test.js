// node --test test/bridge-kick.test.js
// Fast notice (2026-11-30): on the cloud desk a fill reached the bridge 1.2 s after it happened but server.js noticed
// it 14.7 s after, waiting for its 10 s account poll. bridge-kick.js listens to the bridge's live stream and asks for
// one read on a real account change. These tests run a fake bridge stream on a local port.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startBridgeKick, makeCoalescer, makeChangeFilter } = require('../bridge-kick');

const TOKEN = 'test-token';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeBridge() {
  const clients = new Set();
  let seq = 0, refused = 0;
  const server = http.createServer((req, res) => {
    if (req.headers['x-bridge-token'] !== TOKEN) { refused++; res.writeHead(401); return res.end('{"error":"bad token"}'); }
    if (req.url !== '/stream') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    clients.add(res); req.on('close', () => clients.delete(res));
  });
  const frame = (type, account, data) => { const ev = { seq: ++seq, boot_id: 'b', ts_utc: new Date().toISOString(), type, account, data };
    return `id: ${ev.seq}\nevent: ${type}\ndata: ${JSON.stringify(ev)}\n\n`; };
  return {
    listen: (port = 0) => new Promise((r) => server.listen(port, '127.0.0.1', () => r(server.address().port))),
    emit: (type, account, data) => { const f = frame(type, account, data); for (const c of clients) c.write(f); },
    emitMany: (list) => { const f = list.map((e) => frame(e[0], e[1], e[2])).join(''); for (const c of clients) c.write(f); },
    heartbeat: () => { for (const c of clients) c.write(`event: heartbeat\ndata: ${JSON.stringify({ boot_id: 'b', seq })}\n\n`); },
    connected: () => clients.size,
    refused: () => refused,
    close: () => new Promise((r) => { for (const c of clients) c.destroy(); server.close(() => r()); }),
  };
}

async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(10); } return true; }

const ORDER = { order_id: 'o1', instrument: 'MNQ 12-26', action: 'Buy', quantity: 1, state: 'Filled', filled: 1 };

test('a new fill on the bridge stream triggers a read within a second', async () => {
  const bridge = fakeBridge(); const port = await bridge.listen();
  const reads = [];
  const kick = startBridgeKick({ port, token: TOKEN, onChange: async () => { reads.push(Date.now()); } });
  try {
    assert.ok(await until(() => bridge.connected() === 1), 'the kick connects to the stream with the bridge token');
    const t0 = Date.now();
    bridge.emit('execution', 'Sim101', { execution_id: 'e1', instrument: 'MNQ 12-26', quantity: 1, price: 21000 });
    assert.ok(await until(() => reads.length >= 1, 1000), 'read within 1 s');
    assert.ok(reads[0] - t0 < 1000, 'measured delay ' + (reads[0] - t0) + ' ms');
  } finally { kick.stop(); await bridge.close(); }
});

test('a burst (order + execution + position + balance ticks) costs at most two reads, 500 ms apart', async () => {
  const bridge = fakeBridge(); const port = await bridge.listen();
  const starts = [];
  const kick = startBridgeKick({ port, token: TOKEN, onChange: async () => { starts.push(Date.now()); await sleep(60); } });
  try {
    assert.ok(await until(() => bridge.connected() === 1));
    bridge.emitMany([['order', 'Sim101', { ...ORDER, state: 'Working' }], ['order', 'Sim101', ORDER],
      ['execution', 'Sim101', { execution_id: 'e1' }], ['position', 'Sim101', { instrument: 'MNQ 12-26', quantity: 1, avg_price: 21000 }]]);
    for (let i = 0; i < 8; i++) { await sleep(25); bridge.emit('account', 'Sim101', { item: i % 2 ? 'CashValue' : 'RealizedProfitLoss', value: 50000 + i }); }
    await sleep(1500);
    assert.ok(starts.length >= 1 && starts.length <= 2, 'reads: ' + starts.length);
    if (starts.length === 2) assert.ok(starts[1] - starts[0] >= 490, 'gap ' + (starts[1] - starts[0]) + ' ms');
  } finally { kick.stop(); await bridge.close(); }
});

test('price ticks do not ask for a read: open P&L, net liquidation, a position re-sent at the same size, heartbeats', async () => {
  const bridge = fakeBridge(); const port = await bridge.listen();
  let reads = 0;
  const kick = startBridgeKick({ port, token: TOKEN, onChange: async () => { reads++; } });
  try {
    assert.ok(await until(() => bridge.connected() === 1));
    bridge.emit('position', 'Sim101', { instrument: 'EURUSD', quantity: 1, avg_price: 1.1 });
    assert.ok(await until(() => reads === 1));
    await sleep(600);
    bridge.emitMany([['position', 'Sim101', { instrument: 'EURUSD', quantity: 1, avg_price: 1.1, last_price: 1.2, unrealized: 5 }],
      ['account', 'Sim101', { item: 'UnrealizedProfitLoss', value: 5 }], ['account', 'Sim101', { item: 'NetLiquidation', value: 50005 }]]);
    bridge.heartbeat();
    await sleep(700);
    assert.equal(reads, 1, 'no read for ticks');
    bridge.emit('position', 'Sim101', { instrument: 'EURUSD', quantity: 0, avg_price: 0 });
    assert.ok(await until(() => reads === 2), 'a size change (the close) reads');
  } finally { kick.stop(); await bridge.close(); }
});

test('the bridge token is required: a wrong token is refused and nothing is read', async () => {
  const bridge = fakeBridge(); const port = await bridge.listen();
  let reads = 0; const lines = [];
  const kick = startBridgeKick({ port, token: 'wrong', onChange: async () => { reads++; }, log: (l) => lines.push(l), reconnectMs: 50 });
  try {
    assert.ok(await until(() => bridge.refused() >= 2), 'keeps retrying quietly');
    assert.equal(reads, 0);
    assert.equal(lines.length, 1, 'one log line for the outage, not one per retry');
    assert.match(lines[0], /HTTP 401/);
  } finally { kick.stop(); await bridge.close(); }
});

test('a dropped stream reconnects and reads again', async () => {
  const bridge = fakeBridge(); const port = await bridge.listen();
  let reads = 0;
  const kick = startBridgeKick({ port, token: TOKEN, onChange: async () => { reads++; }, reconnectMs: 50 });
  const again = fakeBridge();
  try {
    assert.ok(await until(() => bridge.connected() === 1));
    await bridge.close();
    await sleep(150); // the bridge is gone for a while (a restart)
    await again.listen(port);
    assert.ok(await until(() => again.connected() === 1), 'back on the stream after the bridge restarts');
    again.emit('order', 'Sim101', ORDER);
    assert.ok(await until(() => reads === 1, 1000));
  } finally { kick.stop(); await again.close(); }
});

test('coalescer: leading read at once, one trailing read for the rest of the burst, never closer than the gap', async () => {
  let t = 0; const timers = [];
  const now = () => t;
  const setTimer = (fn, ms) => { timers.push({ fn, at: t + ms }); return timers.length; };
  let runs = 0, release = null;
  const trigger = makeCoalescer(() => { runs++; return new Promise((r) => { release = r; }); }, { minGapMs: 500, now, setTimer });
  trigger(); assert.equal(runs, 1, 'first event reads at once');
  for (let i = 0; i < 20; i++) trigger();
  assert.equal(runs, 1, 'held while the first read runs');
  t = 100; release(); await sleep(0);
  assert.equal(runs, 1, 'the trailing read waits for the 500 ms gap');
  assert.equal(timers.length, 1); assert.equal(timers[0].at, 500);
  t = 500; timers.shift().fn(); assert.equal(runs, 2);
  release(); await sleep(0);
  assert.equal(timers.length, 0, 'nothing more is scheduled after the burst');
});

test('change filter: what counts as an account change', () => {
  const f = makeChangeFilter();
  assert.equal(f('order', { account: 'A', data: ORDER }), true);
  assert.equal(f('execution', { account: 'A', data: {} }), true);
  assert.equal(f('connection', { account: 'A', data: { status: 'Connected' } }), true);
  assert.equal(f('account', { account: 'A', data: { item: 'CashValue' } }), true);
  assert.equal(f('account', { account: 'A', data: { item: 'RealizedProfitLoss' } }), true);
  assert.equal(f('account', { account: 'A', data: { item: 'UnrealizedProfitLoss' } }), false);
  assert.equal(f('account', { account: 'A', data: { item: 'NetLiquidation' } }), false);
  assert.equal(f('position', { account: 'A', data: { instrument: 'X', quantity: 2 } }), true);
  assert.equal(f('position', { account: 'A', data: { instrument: 'X', quantity: 2, unrealized: 9 } }), false);
  assert.equal(f('position', { account: 'B', data: { instrument: 'X', quantity: 2 } }), true, 'per account');
  assert.equal(f('heartbeat', {}), false);
  assert.equal(f('quote', {}), false);
});

// ── server.js wiring: cloud only, the timers stay ─────────────────────────────
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');

test('server.js: the 10 s account poll and the 5 s position watch still run as the backstop', () => {
  assert.match(SERVER, /const TV_BROKER_POLL_MS = 10000;/);
  assert.match(SERVER, /tvBrokerMonitorTimer = setInterval\(pollTVBrokerAccount, TV_BROKER_POLL_MS\);/);
  assert.match(SERVER, /tvPositionWatchTimer = setInterval\(pollTVPositions, TV_POSITION_WATCH_MS\);/);
});

test('server.js: the fast notice starts only on the cloud desk, once, with the bridge token', () => {
  const calls = SERVER.match(/startBridgeKick\(\)/g) || [];
  assert.equal(calls.length, 2, 'one definition, one call');
  assert.match(SERVER, /\n  if \(CLOUD_DESK\) startBridgeKick\(\);/);
  assert.match(SERVER, /if \(bridgeKick \|\| !mcpBridge\.aiRelay\) return;/);
  assert.match(SERVER, /token: mcpBridge\.aiRelay\.token/);
  assert.equal((SERVER.match(/require\('\.\/bridge-kick'\)/g) || []).length, 1, 'loaded only inside startBridgeKick');
});

test('server.js: a change reads positions first and runs the full read only when the position watch did not', () => {
  assert.match(SERVER, /async function bridgeChangeRead\(\) \{\n  const handedOff = await pollTVPositions\(\);\n  if \(!handedOff\) await pollTVBrokerAccount\(\);\n\}/);
  assert.match(SERVER, /await pollTVBrokerAccount\(\);\n    return true; \/\/ fast notice/);
});
