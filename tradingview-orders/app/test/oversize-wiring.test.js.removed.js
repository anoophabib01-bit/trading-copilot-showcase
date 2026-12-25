test('canAct is TRUE only for the exact string "1"', () => {
  const prev = process.env.TV_ALLOW_LIVE_ORDERS;
  try {
    process.env.TV_ALLOW_LIVE_ORDERS = '1';
    assert.strictEqual(oversizeConfig().canAct, true);
    for (const v of ['true', 'yes', '0', '']) {
      process.env.TV_ALLOW_LIVE_ORDERS = v;
      assert.strictEqual(oversizeConfig().canAct, false, JSON.stringify(v) + ' must not enable live orders');
    }
  } finally {
    if (prev === undefined) delete process.env.TV_ALLOW_LIVE_ORDERS;
    else process.env.TV_ALLOW_LIVE_ORDERS = prev;
  }
});

