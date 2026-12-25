test('a cloud desk does not probe an order path it can never use', () => {
  const i = SRC.indexOf("trading_probe_order_entry");
  assert.ok(i > 0, 'probe still exists for the desktop app');
  const before = SRC.slice(Math.max(0, i - 700), i);
  assert.match(before, /if \(CLOUD_DESK\) \{/);
  assert.match(before, /no order path on a cloud desk/);
});
