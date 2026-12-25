test('the order path knows nothing about NT8', () => {
  assert.ok(!/nt8/i.test(bodyOf('async function handleTradeConfirm')));
});
