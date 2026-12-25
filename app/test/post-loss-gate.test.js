'use strict';
// ── Tests for post-loss-gate.js ──────────────────────────────────────────────
// Pure module — no I/O. State is passed in and returned, never read from disk.

const assert = require('node:assert');
const pg = require('../post-loss-gate');

const ACCT = 'test-account';
const NOW = 1000000;

function loss(pnl, overrides) {
  return Object.assign({ pnl: Number(pnl), tradeId: 't1' }, overrides || {});
}
function ctx(overrides) {
  return Object.assign({ account: ACCT, nowMs: NOW, tradeId: 't1', pnl: -340 }, overrides || {});
}

// ── onLossClose ──────────────────────────────────────────────────────────────

// Does not fire on winning trades
{
  const s = pg.onLossClose(pg.defaultState(), loss(150), ctx());
  assert.strictEqual(s.active, false);
  console.log('PASS: winning trade does not activate gate');
}

// Fires on losing trades
{
  const s = pg.onLossClose(pg.defaultState(), loss(-340), ctx());
  assert.strictEqual(s.active, true);
  assert.strictEqual(s.account, ACCT);
  assert.strictEqual(s.pnl, -340);
  assert.strictEqual(s.acked, false);
  console.log('PASS: losing trade activates gate');
}

// Each loss creates a fresh gate (even after ack today)
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  s = pg.acknowledge(s, 'I will wait for my setup to fully form', 1000500).state;
  const r = pg.onLossClose(s, loss(-120, { tradeId: 't2' }), ctx({ nowMs: 2000000 }));
  assert.strictEqual(r.active, true, 'second loss creates fresh gate');
  assert.strictEqual(r.acked, false);
  assert.strictEqual(r.tradeId, 't2', 'tradeId from trade object');
  console.log('PASS: second loss creates fresh gate after ack');
}

// Re-arms timer on second loss same day (still active)
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  const r = pg.onLossClose(s, loss(-120, { tradeId: 't2' }), ctx({ nowMs: 2000000, tradeId: 't2' }));
  assert.strictEqual(r.active, true);
  assert.strictEqual(r.startedAt, 2000000, 'timer reset on second loss');
  assert.strictEqual(r.tradeId, 't2', 'tradeId updated to second loss');
  console.log('PASS: second loss re-arms timer');
}

// Different account — independent
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ account: 'acc-a', nowMs: 1000000 }));
  const r = pg.onLossClose(s, loss(-120), ctx({ account: 'acc-b', nowMs: 2000000 }));
  assert.strictEqual(r.active, true, 'acc-a gate preserved — acc-b loss did not overwrite');
  assert.strictEqual(r.account, 'acc-a');
  console.log('PASS: different account is independent');
}

// No account in ctx — no activation
{
  const s = pg.onLossClose(pg.defaultState(), loss(-340), { nowMs: NOW, pnl: -340 });
  assert.strictEqual(s.active, false);
  console.log('PASS: no account in ctx = no activation');
}

// ── isActive ──────────────────────────────────────────────────────────────────

// Active during gate
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  assert.strictEqual(pg.isActive(s, ACCT, 1000500), true);
  console.log('PASS: isActive true during gate');
}

// Not active after ack
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  s = pg.acknowledge(s, 'I will wait for my setup to fully form', 1000500).state;
  assert.strictEqual(pg.isActive(s, ACCT, 1001000), false);
  console.log('PASS: isActive false after ack');
}

// Not active for different account
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ account: 'acc-a', nowMs: 1000000 }));
  assert.strictEqual(pg.isActive(s, 'acc-b', 1000500), false);
  console.log('PASS: isActive false for different account');
}

// Not active when day changes
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  // next day (86400000 ms later)
  const nextDay = new Date(1000000 + 86400000);
  const nextDayStr = nextDay.toISOString().slice(0, 10);
  assert.strictEqual(pg.isActive(s, ACCT, 86400000 + 1000000), false, 'day changed');
  console.log('PASS: isActive false after day rollover');
}

// ── acknowledge ──────────────────────────────────────────────────────────────

// Rejects short answers
{
  const s = pg.onLossClose(pg.defaultState(), loss(-340), ctx());
  const r = pg.acknowledge(s, 'ok', NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'answer must be at least 10 characters');
  console.log('PASS: short answer rejected');
}

// Rejects ack when no active gate
{
  const r = pg.acknowledge(pg.defaultState(), 'some answer', NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'no active gate');
  console.log('PASS: ack rejected when no gate');
}

// Rejects double ack
{
  let s = pg.onLossClose(pg.defaultState(), loss(-340), ctx());
  s = pg.acknowledge(s, 'I need to wait for my setup', NOW).state;
  const r = pg.acknowledge(s, 'another answer', NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'already acknowledged');
  console.log('PASS: double ack rejected');
}

// Accepts valid answer and preserves all state
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340, { tradeId: 't42' }), ctx());
  const r = pg.acknowledge(s, 'I will wait for my setup to fully form', 1000500);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state.acked, true);
  assert.strictEqual(r.state.ackedAt, 1000500);
  assert.strictEqual(r.state.answer, 'I will wait for my setup to fully form');
  assert.strictEqual(r.state.tradeId, 't42', 'tradeId from trade object preserved after ack');
  assert.strictEqual(r.state.pnl, -340, 'pnl preserved after ack');
  console.log('PASS: valid answer accepted, state preserved');
}

// Exactly 10 chars is accepted
{
  const s = pg.onLossClose(pg.defaultState(), loss(-340), ctx());
  const r = pg.acknowledge(s, '1234567890', NOW);
  assert.strictEqual(r.ok, true);
  console.log('PASS: 10-char answer accepted');
}

// 9 chars is rejected
{
  const s = pg.onLossClose(pg.defaultState(), loss(-340), ctx());
  const r = pg.acknowledge(s, '123456789', NOW);
  assert.strictEqual(r.ok, false);
  console.log('PASS: 9-char answer rejected');
}

// ── view ──────────────────────────────────────────────────────────────────────

// Active gate returns copy
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ nowMs: 1000000 }));
  const v = pg.view(s, ACCT, 1000500);
  assert.strictEqual(v.show, true);
  assert(v.copy !== null);
  assert(v.copy.title.includes('POST-LOSS'));
  assert(v.copy.question.length > 0);
  console.log('PASS: view returns copy when active');
}

// Inactive gate returns null
{
  const v = pg.view(pg.defaultState(), ACCT, NOW);
  assert.strictEqual(v.show, false);
  assert.strictEqual(v.copy, null);
  console.log('PASS: view returns null when inactive');
}

// Different account = inactive
{
  let s = pg.defaultState();
  s = pg.onLossClose(s, loss(-340), ctx({ account: 'acc-a' }));
  const v = pg.view(s, 'acc-b', NOW);
  assert.strictEqual(v.show, false);
  console.log('PASS: view inactive for different account');
}

// ── copyFor ───────────────────────────────────────────────────────────────────

// Loss with negative P&L
{
  const s = { tradeId: 't1', pnl: -340 };
  const c = pg.copyFor(s);
  assert(c.reason.includes('lost $340'), 'reason mentions loss amount');
  console.log('PASS: copyFor includes loss amount');
}

// P&L = 0 (breakeven) — should not say "lost"
{
  const s = { tradeId: 't1', pnl: 0 };
  const c = pg.copyFor(s);
  assert(!c.reason.includes('lost'), 'breakeven does not say lost');
  console.log('PASS: copyFor handles breakeven');
}

// No P&L (null) — generic wording
{
  const s = { tradeId: 't1', pnl: null };
  const c = pg.copyFor(s);
  assert(c.reason.includes('closed a trade'), 'null P&L uses generic wording');
  console.log('PASS: copyFor handles null P&L');
}

console.log('\nAll post-loss-gate tests passed.');
