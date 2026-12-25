test('no market-source call in handleTradeConfirm', () => {
  assert.ok(!bodyOf('async function handleTradeConfirm').includes('marketSource'));
});

