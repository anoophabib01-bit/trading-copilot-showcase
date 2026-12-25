// node --test test/pp-state-cloud-scope.test.js
// Stage 1 (2026-11-29): "When do you get paid?" (PP.clock) pooled every account's trades. On a cloud desk it is the
// open account only, and clock.scope tells the screen which it is, so "across accounts" can change. The owner's app
// is unchanged.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState, clockStores } = require('../pp-state');
const payoutClock = require('../core/payout-clock');

const cfg = { acctSlots: [{ id: 'a', name: 'Eval A', size: '50K', stage: 'EVAL' }, { id: 'b', name: 'Eval B', size: '50K', stage: 'EVAL' }], activeSlotId: 'a', mode: 'eval' };
const row = (t, pnl, flags) => ({ t, x: t + 60000, size: 1, pnl, flags: flags || [] });
const A = { '2026-11-24': [row(1, 100)], '2026-11-25': [row(2, -40, ['oversize'])] };
const B = { '2026-11-24': [row(3, 500)], '2026-11-26': [row(4, 300)], '2026-11-27': [row(5, -900, ['revenge'])] };
function dataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-scope-'));
  for (const [id, trades] of [['a', A], ['b', B]]) {
    fs.mkdirSync(path.join(dir, 'accounts', id), { recursive: true });
    fs.writeFileSync(path.join(dir, 'accounts', id, 'day_trades.json'), JSON.stringify(trades));
  }
  return dir;
}

test('clockStores: cloud passes the open account only; the owner\'s app passes every account', () => {
  const read = (id) => ({ a: A, b: B })[id];
  assert.deepEqual(clockStores(cfg.acctSlots, 'a', true, read), [A]);
  assert.deepEqual(clockStores(cfg.acctSlots, 'b', true, read), [B]);
  assert.deepEqual(clockStores(cfg.acctSlots, 'a', false, read), [A, B]);
  assert.deepEqual(clockStores([], undefined, true, () => ({})), [{}], 'no account open: an empty record, not every account');
});

test('cloud desk: the clock counts the open account\'s trades and says so', () => {
  const dir = dataDir();
  const st = buildPpState(dir, cfg, { rules: {}, mode: 'eval', cloud: true });
  assert.equal(st.clock.scope, 'account');
  assert.equal(st.clock.tradingDays, 2);
  assert.equal(st.clock.ledger.trades, 2);
  assert.equal(st.clock.ledger.youTotal, 60);
  assert.deepEqual(st.clock.ledger.byFlag.map((f) => f.flag), ['oversize'], 'the other account\'s broken rule is not this account\'s');
  const other = buildPpState(dir, Object.assign({}, cfg, { activeSlotId: 'b' }), { rules: {}, mode: 'eval', cloud: true });
  assert.equal(other.clock.tradingDays, 3);
  assert.equal(other.clock.ledger.youTotal, -100);
});

test('the owner\'s app: every account, as before, and the scope says all', () => {
  const st = buildPpState(dataDir(), cfg, { rules: {}, mode: 'eval' });
  assert.equal(st.clock.scope, 'all');
  assert.equal(st.clock.tradingDays, 4);
  assert.equal(st.clock.ledger.trades, 5);
  assert.equal(st.clock.ledger.youTotal, -40);
});

test('the maths is payout-clock.js\'s own: the cloud clock equals buildClock over the open account', () => {
  const st = buildPpState(dataDir(), cfg, { rules: {}, mode: 'eval', cloud: true });
  const { scope, ...clock } = st.clock;
  const want = payoutClock.buildClock({ stage: 'EVAL', remaining: 0, funded: { have: 0 }, stores: [A] });
  assert.deepEqual(clock.ledger, want.ledger);
  assert.equal(clock.costPerDay, want.costPerDay);
  assert.equal(clock.you.perDay, want.you.perDay);
});
