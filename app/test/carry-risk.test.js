'use strict';
// ── Tests for carry-risk.js ──────────────────────────────────────────────────

const assert = require('node:assert');
const { averageHold, assessPosition, assessAll } = require('../carry-risk');

// ── averageHold ───────────────────────────────────────────────────────────────

// No history
{
  assert.strictEqual(averageHold([], 'MNQ', 'engulf'), null);
  console.log('PASS: no history = null');
}

// Different instrument
{
  const history = [{ instrument: 'MGC', holdMinutes: 30, setup: 'engulf' }];
  assert.strictEqual(averageHold(history, 'MNQ', 'engulf'), null);
  console.log('PASS: wrong instrument excluded');
}

// Computes average
{
  const history = [
    { instrument: 'MNQ', holdMinutes: 10, setup: 'engulf' },
    { instrument: 'MNQ', holdMinutes: 20, setup: 'engulf' },
    { instrument: 'MNQ', holdMinutes: 30, setup: 'sfp' },
  ];
  assert.strictEqual(averageHold(history, 'MNQ', 'engulf'), 15);
  console.log('PASS: average hold computed for matching setup');
}

// Ignores zero/negative holds
{
  const history = [
    { instrument: 'MNQ', holdMinutes: 10, setup: 'engulf' },
    { instrument: 'MNQ', holdMinutes: 0, setup: 'engulf' },
    { instrument: 'MNQ', holdMinutes: -5, setup: 'engulf' },
  ];
  assert.strictEqual(averageHold(history, 'MNQ', 'engulf'), 10);
  console.log('PASS: ignores zero/negative holds');
}

// ── assessPosition ────────────────────────────────────────────────────────────

// No avg hold — unknown
{
  const r = assessPosition({ heldMinutes: 10 }, null);
  assert.strictEqual(r.risk, 'unknown');
  console.log('PASS: no avg hold = unknown');
}

// Under 1x avg = green
{
  const r = assessPosition({ heldMinutes: 5 }, 10);
  assert.strictEqual(r.risk, 'green');
  assert.strictEqual(r.flag, null);
  console.log('PASS: under 1x avg = green');
}

// 1-2x avg = yellow
{
  const r = assessPosition({ heldMinutes: 15 }, 10);
  assert.strictEqual(r.risk, 'yellow');
  assert.ok(r.flag.includes('1.5x'));
  console.log('PASS: 1-2x avg = yellow');
}

// 2x+ avg = red
{
  const r = assessPosition({ heldMinutes: 25 }, 10);
  assert.strictEqual(r.risk, 'red');
  assert.ok(r.flag.includes('2.5x'));
  console.log('PASS: 2x+ avg = red');
}

// Exactly 2x = red
{
  const r = assessPosition({ heldMinutes: 20 }, 10);
  assert.strictEqual(r.risk, 'red');
  console.log('PASS: exactly 2x = red');
}

// ── assessAll ─────────────────────────────────────────────────────────────────

{
  const positions = [
    { instrument: 'MNQ', setup: 'engulf', heldMinutes: 5 },
    { instrument: 'MNQ', setup: 'sfp', heldMinutes: 25 },
  ];
  const history = [
    { instrument: 'MNQ', holdMinutes: 10, setup: 'engulf' },
    { instrument: 'MNQ', holdMinutes: 10, setup: 'sfp' },
  ];
  const results = assessAll(positions, history);
  assert.strictEqual(results[0].risk, 'green');
  assert.strictEqual(results[1].risk, 'red');
  console.log('PASS: assessAll evaluates all positions');
}

console.log('\nAll carry-risk tests passed.');
