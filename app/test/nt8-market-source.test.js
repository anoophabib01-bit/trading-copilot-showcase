'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createNt8Source } = require('../nt8-market-source.js');
const { CAPABILITIES } = require('../market-source.js');

const bar = (time) => ({ time, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 });

function fakeMarket(over = {}) {
  const calls = [];
  return {
    calls,
    frontContract: async (root) => { calls.push(['front', root]); return { contract: root + ' 12-26', contractMonth: '2026-12' }; },
    getBars: async (contract, tf, count, opts) => { calls.push(['bars', contract, tf, count, opts]); return [bar(1000), bar(1300)]; },
    getQuote: async () => ({ last: 28750.25, bid: 28750, ask: 28750.5, ageMs: 40 }),
    ...over,
  };
}

test('it provides every capability the source layer needs', () => {
  const s = createNt8Source({ market: fakeMarket() });
  for (const c of CAPABILITIES) assert.equal(typeof s[c], 'function', c);
});

test('getBars asks for the forming bar, as the app expects from TradingView', async () => {
  const m = fakeMarket();
  await createNt8Source({ market: m }).getBars('15', 40);
  assert.deepEqual(m.calls.find((c) => c[0] === 'bars'), ['bars', 'MNQ 12-26', '15', 40, { forming: true }]);
});

test('getBarsAndLabels returns bars with no Pine label text', async () => {
  const r = await createNt8Source({ market: fakeMarket() }).getBarsAndLabels('5', 5);
  assert.equal(r.bars.length, 2);
  assert.equal(r.labelText, '');
});

test('getQuote returns the last price as a number', async () => {
  assert.equal(await createNt8Source({ market: fakeMarket() }).getQuote(), 28750.25);
});

test('a stale quote is refused, not returned as current', async () => {
  const market = fakeMarket({ getQuote: async () => ({ last: 1, ageMs: 60000 }) });
  await assert.rejects(createNt8Source({ market, maxQuoteAgeMs: 30000 }).getQuote(), /stale/i);
});

test('getSymbol returns the front contract', async () => {
  assert.equal(await createNt8Source({ market: fakeMarket() }).getSymbol(), 'MNQ 12-26');
});

test('getKeyLevels has the shape getKeyLevelsSnapshot returns', async () => {
  const r = await createNt8Source({ market: fakeMarket() }).getKeyLevels();
  assert.equal(typeof r.content[0].text, 'string');
});

test('the front contract is cached, then looked up again after an hour', async () => {
  let now = 0;
  const m = fakeMarket();
  const s = createNt8Source({ market: m, now: () => now });
  await s.getSymbol();
  await s.getSymbol();
  assert.equal(m.calls.filter((c) => c[0] === 'front').length, 1);
  now = 3600001;
  await s.getSymbol();
  assert.equal(m.calls.filter((c) => c[0] === 'front').length, 2);
});

test('a failed read rejects to the caller', async () => {
  const market = fakeMarket({ getBars: async () => { throw new Error('no bars'); } });
  await assert.rejects(createNt8Source({ market }).getBars('5', 5), /no bars/);
});

test('nothing in server.js uses this source yet', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!src.includes('nt8-market-source'));
});

test('the bridge can include the forming bar on request', () => {
  const cs = fs.readFileSync(path.join(__dirname, '..', '..', 'NT8_BRIDGE', 'ninjascript', 'NTBridge.cs'), 'utf8');
  assert.ok(cs.includes('Get(q, "forming") == "1"'));
  assert.ok(cs.includes('includeForming ? bars.Count : BarFilter.ClosedCount(closes, DateTime.UtcNow)'));
});

test('bar reads run one at a time, because the bridge refuses a crowd', async () => {
  let active = 0;
  let peak = 0;
  const getBars = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return [bar(1000), bar(1300), bar(1600)];
  };
  const s = createNt8Source({ market: fakeMarket({ getBars }) });
  await Promise.all([s.getKeyLevels(), s.getBars('5', 3), s.getBars('15', 3), s.getBarsAndLabels('60', 3)]);
  assert.equal(peak, 1);
});

test('one failed bar read does not block the next', async () => {
  let n = 0;
  const getBars = async () => { n++; if (n === 1) throw new Error('first failed'); return [bar(1000)]; };
  const s = createNt8Source({ market: fakeMarket({ getBars }) });
  const [a, b] = await Promise.allSettled([s.getBars('5', 3), s.getBars('15', 3)]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'fulfilled');
});
