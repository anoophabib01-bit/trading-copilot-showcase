'use strict';
// ── Tests for session-arc.js ─────────────────────────────────────────────────

const assert = require('node:assert');
const { compute } = require('../session-arc');

// ── base: clean day ───────────────────────────────────────────────────────────

{
  const r = compute({ trades: [], dayPnl: 0, peakEquity: 0, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.arcColor, 'green');
  assert.strictEqual(r.lossStreak, 0);
  assert.strictEqual(r.givebackTotal, 0);
  assert.strictEqual(r.tradesRemaining, 10);
  console.log('PASS: clean day = green');
}

// ── loss streak ───────────────────────────────────────────────────────────────

{
  const r = compute({ trades: [{ pnl: -50 }, { pnl: -30 }], dayPnl: -80, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.lossStreak, 2);
  assert.strictEqual(r.arcColor, 'red', '2 losses = red');
  assert.strictEqual(r.sessionBreakImminent, true);
  console.log('PASS: 2 losses = red + session break imminent');
}

{
  const r = compute({ trades: [{ pnl: 50 }, { pnl: -30 }], dayPnl: 20, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.lossStreak, 1);
  assert.strictEqual(r.arcColor, 'yellow', '1 loss = yellow');
  console.log('PASS: 1 loss = yellow');
}

// ── R:R calculation ──────────────────────────────────────────────────────────

{
  const r = compute({ trades: [{ pnl: 100 }, { pnl: -50 }], dayPnl: 50, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.liveRR, 2, 'R:R = 2:1');
  console.log('PASS: R:R calculated');
}

{
  const r = compute({ trades: [{ pnl: -100 }, { pnl: -50 }], dayPnl: -150, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.liveRR, null, 'no wins = null R:R');
  console.log('PASS: no wins = null R:R');
}

// ── giveback ──────────────────────────────────────────────────────────────────

{
  const r = compute({ trades: [{ pnl: 200 }, { pnl: -150 }], dayPnl: 50, peakEquity: 200, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.givebackTotal, 150);
  assert.strictEqual(r.arcColor, 'yellow', 'giveback > 0 = yellow');
  console.log('PASS: giveback tracked, triggers yellow');
}

// ── day progress ──────────────────────────────────────────────────────────────

{
  const r = compute({ trades: [{ pnl: -240 }], dayPnl: -240, peakEquity: 0, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.dayProgress, 80, '240/300 = 80%');
  assert.strictEqual(r.arcColor, 'red', 'dayProgress >= 80 = red');
  console.log('PASS: day progress tracked, triggers red at 80%');
}

// ── violation score ──────────────────────────────────────────────────────────

{
  const r = compute({ trades: [{ pnl: 50 }], dayPnl: 50, maxTrades: 10, dayStop: -300, violationScore: 45 });
  assert.strictEqual(r.violationScore, 45);
  assert.strictEqual(r.arcColor, 'yellow', 'violation 45 = yellow');
  console.log('PASS: violation score tracked');
}

{
  const r = compute({ trades: [{ pnl: 50 }], dayPnl: 50, maxTrades: 10, dayStop: -300, violationScore: 70 });
  assert.strictEqual(r.arcColor, 'red', 'violation 70 = red');
  console.log('PASS: violation score > 60 = red');
}

// ── edge cases ────────────────────────────────────────────────────────────────

// No trades, P&L positive — still green
{
  const r = compute({ trades: [], dayPnl: 500, peakEquity: 500, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.arcColor, 'green');
  assert.strictEqual(r.liveRR, null);
  console.log('PASS: green day with no trades');
}

// Giveback but no losses (was up, gave back, now flat)
{
  const r = compute({ trades: [{ pnl: 200 }, { pnl: -200 }], dayPnl: 0, peakEquity: 200, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.givebackTotal, 200);
  assert.strictEqual(r.arcColor, 'yellow');
  console.log('PASS: giveback from flat day = yellow');
}

// Exactly at day stop
{
  const r = compute({ trades: [{ pnl: -300 }], dayPnl: -300, peakEquity: 0, maxTrades: 10, dayStop: -300, violationScore: 0 });
  assert.strictEqual(r.dayProgress, 100);
  assert.strictEqual(r.arcColor, 'red');
  console.log('PASS: at day stop = red');
}

console.log('\nAll session-arc tests passed.');
