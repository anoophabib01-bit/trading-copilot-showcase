'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createNt8Market } = require('../nt8-market-client.js');

const TOKEN = 'market-token-do-not-log-5678';
const mockPath = path.join(__dirname, '..', '..', 'NT8_BRIDGE', 'mock', 'mock-bridge.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nt8-market-'));
let nextPort = 8450 + (process.pid % 400);

async function withMock(fn, opts = {}) {
  const port = nextPort++;
  const child = spawn(process.execPath, [mockPath, '--port', port, '--token', TOKEN, '--log', path.join(tmp, port + '.jsonl')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const fault = (name) => fetch(`http://127.0.0.1:${port}/__fault`, {
    method: 'POST', headers: { 'X-Bridge-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ fault: name }),
  });
  try {
    await fn({ market: createNt8Market({ port, token: TOKEN, ...opts }), fault });
  } finally {
    child.kill();
  }
}

test('getBars returns app bars with open times', async () => {
  await withMock(async ({ market }) => {
    const bars = await market.getBars('MNQ 12-26', '5', 3);
    assert.equal(bars.length, 3);
    assert.deepEqual(Object.keys(bars[0]).sort(), ['close', 'high', 'low', 'open', 'time', 'volume']);
    assert.equal(bars[1].time - bars[0].time, 300);
    assert.equal(bars[0].time % 300, 0);
  });
});

test('frontContract names the contract', async () => {
  await withMock(async ({ market }) => {
    assert.deepEqual(await market.frontContract('MNQ'), { contract: 'MNQ 12-26', contractMonth: '2026-12' });
  });
});

test('getQuote returns the latest price', async () => {
  await withMock(async ({ market }) => {
    const q = await market.getQuote('MNQ 12-26');
    assert.equal(typeof q.last, 'number');
    assert.equal(typeof q.ageMs, 'number');
  });
});

test('version reports the contract', async () => {
  await withMock(async ({ market }) => {
    assert.equal((await market.version()).minAppContract, 1);
  });
});

test('an unknown instrument rejects with its name', async () => {
  await withMock(async ({ market, fault }) => {
    await fault('unknownInstrument');
    await assert.rejects(market.getBars('NOPE 12-26', '5', 3), /NOPE 12-26/);
  });
});

test('no data rejects, it does not return an empty list', async () => {
  await withMock(async ({ market, fault }) => {
    await fault('noData');
    await assert.rejects(market.getBars('MNQ 12-26', '5', 3), /no bars/i);
    await assert.rejects(market.getQuote('MNQ 12-26'), /no market data/i);
  });
});

test('a slow bridge rejects at timeoutMs', async () => {
  await withMock(async ({ market, fault }) => {
    await fault('slow');
    await assert.rejects(market.getBars('MNQ 12-26', '5', 3), /timed out/i);
  }, { timeoutMs: 100 });
});

test('an unreachable bridge rejects', async () => {
  await assert.rejects(createNt8Market({ port: 1, token: TOKEN, timeoutMs: 500 }).version());
});

test('the token never appears in an error', async () => {
  await withMock(async ({ market, fault }) => {
    await fault('noData');
    const err = await market.getBars('MNQ 12-26', '5', 3).catch((e) => e);
    assert.ok(!String(err.message).includes(TOKEN));
  });
});

test('the oldest returned bar still knows the bar before it', async (t) => {
  const h = 3600;
  let asked = '';
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked = String(url);
    const row = (close_utc) => ({ close_utc, open: 1, high: 2, low: 0, close: 1, volume: 1 });
    return new Response(JSON.stringify({ bars: [row(38 * h), row(41 * h), row(45 * h)] }), { status: 200 });
  });
  const bars = await createNt8Market({ port: 1, token: TOKEN }).getBars('MNQ 12-26', '240', 2);
  assert.ok(asked.includes('count=3'));
  assert.deepEqual(bars.map((b) => b.time), [38 * h, 41 * h]);
});
