'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildSnapshot, onboardingSteps, readDashboard, readOnboarding } = require('../nt8-dashboard.js');

const accounts = [
  { name: 'Sim101', connection: 'Connected', net_liquidation: 101000, realized_pnl: 50, unrealized_pnl: -10 },
  { name: 'TDFY1', connection: 'Disconnected', net_liquidation: 49000, realized_pnl: 0, unrealized_pnl: 0 },
];

test('snapshot totals, side and flat rows', () => {
  const s = buildSnapshot({
    health: { ok: true, version: '1.3.0', read_only: true, uptime_seconds: 5 },
    accounts,
    positionsByAccount: { Sim101: [{ instrument: 'MNQ 12-26', quantity: -2, avg_price: 100 }, { instrument: 'MGC 12-26', quantity: 0 }], TDFY1: [] },
    ordersByAccount: { Sim101: [{ instrument: 'MNQ 12-26', action: 'Sell', type: 'Market', quantity: 2, filled: 2, state: 'Filled', time_utc: '2026-11-08T10:00:00Z' }] },
    alerts: [],
  });
  assert.strictEqual(s.connected, true);
  assert.strictEqual(s.totals.netLiq, 49000, 'Sim101 is practice money and stays out of the total');
  assert.strictEqual(s.totals.accounts, 1);
  assert.strictEqual(s.positions.length, 1);
  assert.deepStrictEqual([s.positions[0].instrument, s.positions[0].side, s.positions[0].qty], ['MNQZ6', 'Short', 2]);
  assert.strictEqual(s.recent.length, 1);
  assert.strictEqual(s.working.length, 0);
});

test('bridge down gives a disconnected snapshot and says why', async () => {
  const api = { health: async () => { throw new Error('connect ECONNREFUSED'); } };
  const s = await readDashboard(api);
  assert.strictEqual(s.connected, false);
  assert.match(s.errors[0], /ECONNREFUSED/);
});

test('one account failing does not blank the rest', async () => {
  const api = {
    health: async () => ({ ok: true }),
    accounts: async () => ({ accounts }),
    positions: async (n) => { if (n === 'TDFY1') throw new Error('boom'); return { positions: [{ instrument: 'MNQ 12-26', quantity: 1, avg_price: 1 }] }; },
    orders: async () => ({ orders: [] }),
    alerts: async () => ({ alerts: [{ time_utc: 't', code: 'NO_STOP', account: 'Sim101', message: 'm' }] }),
  };
  const s = await readDashboard(api);
  assert.strictEqual(s.positions.length, 1);
  assert.strictEqual(s.alerts[0].code, 'NO_STOP');
  assert.ok(s.errors.some((e) => /positions TDFY1/.test(e)));
});

test('onboarding marks only what is really done', () => {
  const steps = onboardingSteps({ tokenFound: true, health: { ok: true }, accounts, nt8Account: 'Sim101' });
  assert.ok(steps.every((s) => s.ok));
  const down = onboardingSteps({ tokenFound: true, health: null, healthError: 'ECONNREFUSED', accounts: [], nt8Account: 'Sim101' });
  assert.deepStrictEqual(down.filter((s) => !s.ok).map((s) => s.id), ['running', 'accounts', 'connected', 'linked', 'health']);
  const unlinked = onboardingSteps({ tokenFound: true, health: { ok: true }, accounts, nt8Account: 'Nope' });
  assert.deepStrictEqual(unlinked.filter((s) => !s.ok).map((s) => s.id), ['linked']);
});

test('readOnboarding survives an unreachable bridge', async () => {
  const steps = await readOnboarding({ health: async () => { throw new Error('nope'); } }, { tokenFound: true, nt8Account: '' });
  assert.strictEqual(steps.find((s) => s.id === 'running').ok, false);
});
