'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseSse, readBridgeToken, createNt8Feed } = require('../nt8-feed-client.js');

const TOKEN = 'test-token-do-not-log-1234';
const ACCOUNT = 'LUCID';
const mockPath = path.join(__dirname, '..', '..', 'NT8_BRIDGE', 'mock', 'mock-bridge.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nt8-client-'));
let nextPort = 7900 + (process.pid % 500);

async function startMock() {
  const port = nextPort++;
  const child = spawn(process.execPath, [mockPath, '--port', port, '--token', TOKEN, '--heartbeat-ms', '50', '--log', path.join(tmp, port + '.jsonl')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const post = (route, body) => fetch(`http://127.0.0.1:${port}${route}`, {
    method: 'POST', headers: { 'X-Bridge-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());
  return {
    port,
    stop: () => child.kill(),
    emit: (type, data, account = ACCOUNT) => post('/__emit', { type, account, data }),
    fault: (fault) => post('/__fault', { fault }),
    quote: () => post('/__quote', {}),
  };
}

async function until(cond, label) {
  for (let i = 0; i < 300; i++) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('timed out waiting for: ' + label);
}

const fill = (id) => ({ execution_id: id, order_id: 'o', instrument: 'MNQ 12-26', side: 'Long', quantity: 1, price: 100, commission: 0.5, time_et: 't' });

async function withFeed(fn, opts = {}) {
  const mock = await startMock();
  await mock.emit('account', { item: 'CashValue', value: 25000 });
  const logs = [];
  const feed = createNt8Feed({ port: mock.port, token: TOKEN, account: ACCOUNT, reconnectMs: 20, staleMs: 200, onLog: (l) => logs.push(l), ...opts });
  feed.start();
  try {
    await until(() => feed.getState().trusted, 'first trust');
    await fn({ mock, feed, logs });
  } finally {
    feed.stop();
    mock.stop();
  }
}

test('parseSse returns whole frames and keeps a partial frame in rest', () => {
  const { frames, rest } = parseSse('id: 1\nevent: position\ndata: {"a":1}\n\nid: 2\nevent: po');
  assert.deepEqual(frames, [{ id: '1', event: 'position', data: '{"a":1}' }]);
  assert.equal(rest, 'id: 2\nevent: po');
});

test('readBridgeToken reads the token line', () => {
  const p = path.join(tmp, 'bridge.config');
  fs.writeFileSync(p, '# c\nport=8765\ntoken=abc123\r\nwatchAccounts=\n');
  assert.equal(readBridgeToken(p), 'abc123');
});

test('readBridgeToken returns empty for a missing file', () => {
  assert.equal(readBridgeToken(path.join(tmp, 'nope')), '');
});

test('connects, snapshots, then applies newer events', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.emit('execution', fill('e1'));
    await until(() => feed.getState().executions.length === 1, 'fill arrives');
    assert.equal(feed.getState().trusted, true);
  });
});

test('a dropped event triggers a resync and recovers the fill', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.fault('dropEvent');
    await mock.emit('execution', fill('lost'));
    await mock.emit('execution', fill('next'));
    await until(() => feed.getState().executions.length === 2 && feed.getState().trusted, 'both fills after resync');
  });
});

test('a dropped final event is caught by the heartbeat', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.fault('dropEvent');
    await mock.emit('execution', fill('lost-last'));
    await until(() => feed.getState().executions.some((e) => e.executionId === 'lost-last'), 'fill recovered without another event');
  });
});

test('a repeated event does not double a fill', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.fault('repeatEvent');
    await mock.emit('execution', fill('twice'));
    await mock.emit('account', { item: 'CashValue', value: 25001 });
    await until(() => feed.getState().balance === 25001, 'later event');
    assert.equal(feed.getState().executions.length, 1);
  });
});

test('reordered events recover through a resync', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.fault('reorderEvents');
    await mock.emit('execution', fill('first'));
    await mock.emit('execution', fill('second'));
    await until(() => feed.getState().executions.length === 2 && feed.getState().trusted, 'both fills');
  });
});

test('a restart with a new boot_id resyncs and keeps the open position', async () => {
  await withFeed(async ({ mock, feed }) => {
    await mock.emit('position', { instrument: 'MNQ 12-26', quantity: 2, avg_price: 100 });
    await until(() => feed.getState().positions.length === 1, 'position');
    const before = feed.getState().bootId;
    await mock.fault('restart');
    await until(() => feed.getState().bootId !== before && feed.getState().trusted, 'new boot');
    assert.equal(feed.getState().positions[0].qty, 2);
    assert.equal(feed.getState().executions.length, 0);
  });
});

test('silence past staleMs drops trust, then reconnects', async () => {
  await withFeed(async ({ mock, feed }) => {
    const seen = [];
    await mock.fault('silence');
    await until(() => { seen.push(feed.getState().trusted); return seen.includes(false) && feed.getState().trusted; }, 'trust lost and restored');
  });
});

test('an unreachable bridge reports untrusted and never throws', async () => {
  const states = [];
  const feed = createNt8Feed({ port: 1, token: TOKEN, account: ACCOUNT, reconnectMs: 20, onState: (s) => states.push(s) });
  feed.start();
  await new Promise((r) => setTimeout(r, 100));
  feed.stop();
  assert.equal(feed.getState().trusted, false);
});

test('a wrong token stays untrusted', async () => {
  const mock = await startMock();
  const feed = createNt8Feed({ port: mock.port, token: 'wrong', account: ACCOUNT, reconnectMs: 20 });
  feed.start();
  await new Promise((r) => setTimeout(r, 100));
  feed.stop();
  mock.stop();
  assert.equal(feed.getState().trusted, false);
});

test('the token never appears in log output', async () => {
  await withFeed(async ({ mock, feed, logs }) => {
    const before = feed.getState().bootId;
    await mock.fault('restart');
    await until(() => feed.getState().bootId !== before, 'restart');
    assert.ok(logs.length > 0);
    assert.ok(logs.every((l) => !l.includes(TOKEN)));
  });
});

test('quote frames take no seq and never disturb the account state', async () => {
  await withFeed(async ({ mock, feed, logs }) => {
    const seq = feed.getState().seq;
    await mock.quote();
    await mock.quote();
    await mock.emit('execution', fill('after-quotes'));
    await until(() => feed.getState().executions.length === 1, 'fill');
    assert.equal(feed.getState().seq, seq + 1);
    assert.equal(feed.getState().trusted, true);
    assert.ok(!logs.some((l) => l.includes('resync')));
  });
});

test('stop ends the feed and it stays stopped', async () => {
  await withFeed(async ({ mock, feed }) => {
    feed.stop();
    await new Promise((r) => setTimeout(r, 50));
    await mock.emit('execution', fill('after-stop'));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(feed.getState().trusted, false);
    assert.equal(feed.getState().executions.length, 0);
  });
});

test('the stream dying during the snapshot is not an unhandled rejection', async () => {
  const seen = [];
  const onReject = (e) => seen.push(e);
  process.on('unhandledRejection', onReject);
  try {
    await withFeed(async ({ mock, feed }) => {
      const before = feed.getState().bootId;
      await mock.fault('dieOnSnapshot');
      await mock.fault('restart');
      await until(() => feed.getState().bootId !== before && feed.getState().trusted, 'recovers');
    });
    assert.deepEqual(seen, []);
  } finally {
    process.off('unhandledRejection', onReject);
  }
});
