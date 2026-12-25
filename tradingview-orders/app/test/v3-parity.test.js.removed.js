test('no new screen can place an order; offer ticket only raises a ticket', () => {
  const src = read('v3-parity.jsx');
  assert.ok(!/trading_place_market_order|trade-confirm-request|placeMarketOrder/.test(src));
  assert.match(read('live-ws.js'), /offerTicket: function \(t\) \{ return fire\(Object\.assign\(\{ type: 'panel-order-request' \}, t\)\); \}/);
});

