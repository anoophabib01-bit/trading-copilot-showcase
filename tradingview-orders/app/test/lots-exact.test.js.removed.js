test('the forex desk refuses a panel order and a Telegram order: it is read-only', () => {
  const ro = /if \(marketProfile\.profile\(\)\.market === 'forex'\) return \{ ok: false, reason: 'this desk is read-only: orders are placed in ' \+ SW\.platformName\(\) \};/;
  assert.match(fnBody('function handlePanelOrderRequest('), ro);
  assert.match(fnBody('async function tgPlaceOrder('), ro);
  // futures checks unchanged
  assert.match(fnBody('function handlePanelOrderRequest('), /reason: 'size must be a whole number >= 1'/);
  assert.match(fnBody('async function tgPlaceOrder('), /reason: 'size must be a whole number'/);
});

