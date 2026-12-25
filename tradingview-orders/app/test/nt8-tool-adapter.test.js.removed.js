test('an order goes to the bridge with its stop and target', async () => {
  const api = fakeApi();
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 28700, targetPrice: 28800 }));
  assert.equal(r.success, true);
  const [, o] = api.calls[0];
  assert.deepEqual([o.side, o.qty, o.stop, o.target, o.instrument], ['buy', 1, 28700, 28800, 'MNQ 12-26']);
  assert.equal(o.dryRun, false);
  assert.ok(o.requestId.length > 8);
  b.stop();
});

test('a refused order comes back as a failure', async () => {
  const b = bridge({ api: { placeOrder: async () => ({ ok: false, reason: 'orders are off' }) } });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1 }));
  assert.equal(r.success, false);
  assert.match(r.error, /orders are off/);
  b.stop();
});

test('an order from the app without live switched on is refused, never reported as filled', async () => {
  const api = fakeApi({ placeOrder: async () => ({ ok: true, submitted: false }) });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1 }));
  assert.equal(r.success, false);
  assert.match(r.error, /dry run/i);
  b.stop();
});

test('an explicit dry-run request reports success with dryRun true', async () => {
  const api = fakeApi({ placeOrder: async () => ({ ok: true, submitted: false }) });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0 });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1, dryRun: true }));
  assert.equal(r.success, true);
  assert.equal(r.dryRun, true);
  b.stop();
});

test('live orders need the adapter switch as well as the request', async () => {
  const api = fakeApi();
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1 });
  assert.equal(api.calls[0][1].dryRun, false);
  b.stop();
});

test('a close goes to the close route, never a new bracket order', async () => {
  const closes = [];
  const api = fakeApi({ closePosition: async (o) => { closes.push(o); return { ok: true, submitted: true }; } });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { kind: 'flatten', side: 'buy', qty: 3, symbol: 'MNQZ6' }));
  assert.equal(r.success, true);
  assert.deepEqual([closes[0].instrument, closes[0].qty], ['MNQ 12-26', 3]);
  assert.equal(api.calls.length, 0);
  b.stop();
});

test('the app request id is used, so a re-confirm cannot double up', async () => {
  const api = fakeApi();
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1, requestId: 'app-123' });
  assert.equal(api.calls[0][1].requestId, 'app-123');
  b.stop();
});

test('a lost reply checks the order book before reporting failure', async () => {
  const api = fakeApi({
    placeOrder: async () => { throw new Error('timed out'); },
    orders: async () => ({ orders: [{ account: ACCOUNT, name: 'PP-abcd1234', order_id: 'z9', state: 'Filled', action: 'Buy', type: 'Market', quantity: 1, filled: 1, avg_fill_price: 1, time_utc: '2026-11-02T12:00:00.000Z' }] }),
  });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1, requestId: 'abcd1234-rest' }));
  assert.equal(r.success, true);
  assert.equal(r.orderId, 'z9');
  b.stop();
});

test('a lost reply with no order found says the state is unknown', async () => {
  const api = fakeApi({ placeOrder: async () => { throw new Error('timed out'); }, orders: async () => ({ orders: [] }) });
  const b = createNt8Bridge({ api, market: fakeMarket(), account: ACCOUNT, heartbeatMs: 0, liveOrders: true });
  await b.start();
  const r = parse(await b.callTool('trading_place_market_order', { side: 'buy', qty: 1, stopPrice: 1, requestId: 'abcd1234' }));
  assert.equal(r.success, false);
  assert.match(r.error, /check NinjaTrader/i);
  b.stop();
});

