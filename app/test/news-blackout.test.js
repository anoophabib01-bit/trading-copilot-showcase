'use strict';
// ── Tests for news-blackout.js ───────────────────────────────────────────────

const assert = require('node:assert');
const nb = require('../news-blackout');

const NOW = 1000000;

// ── nearestHighImpact ────────────────────────────────────────────────────────

// No events
{
  const r = nb.nearestHighImpact([], NOW);
  assert.strictEqual(r, null);
  console.log('PASS: no events = null');
}

// No high-impact events
{
  const r = nb.nearestHighImpact([{ name: 'Low Impact', time: NOW + 60000, impact: 'low' }], NOW);
  assert.strictEqual(r, null);
  console.log('PASS: low impact events ignored');
}

// Finds nearest high-impact event — not in blackout (event is 8 min away)
{
  const events = [
    { name: 'CPI', time: NOW + 600000, impact: 'high' },
    { name: 'NFP', time: NOW + 480000, impact: 'high' },
  ];
  const r = nb.nearestHighImpact(events, NOW);
  assert.strictEqual(r.event.name, 'NFP', 'nearest event');
  assert.strictEqual(r.inBlackout, false, '8 min away = no blackout');
  console.log('PASS: finds nearest event, not in blackout');
}

// In pre-window (2 min before event)
{
  const r = nb.nearestHighImpact([{ name: 'NFP', time: NOW + 300000, impact: 'high' }], NOW + 180000);
  assert.strictEqual(r.inPreWindow, true, '1 min before = in 2-min pre-window');
  assert.strictEqual(r.inBlackout, true);
  console.log('PASS: pre-window detected');
}

// In post-window (5 min after event)
{
  const r = nb.nearestHighImpact([{ name: 'NFP', time: NOW + 300000, impact: 'high' }], NOW + 360000);
  assert.strictEqual(r.inPostWindow, true);
  assert.strictEqual(r.inBlackout, true);
  console.log('PASS: post-window detected');
}

// Outside windows — far from event
{
  const r = nb.nearestHighImpact([{ name: 'NFP', time: NOW + 300000, impact: 'high' }], NOW + 600000);
  assert.strictEqual(r.inBlackout, false);
  console.log('PASS: outside windows = not in blackout');
}

// ── reducedSize ──────────────────────────────────────────────────────────────

{
  const r = nb.reducedSize({ inBlackout: true, event: { name: 'NFP' }, timeUntilEvent: 120000 }, 4, 0.5);
  assert.strictEqual(r.reduced, true);
  assert.strictEqual(r.reducedSize, 2);
  assert.strictEqual(r.originalSize, 4);
  console.log('PASS: size reduced by 50%');
}

// No reduction when not in blackout
{
  const r = nb.reducedSize({ inBlackout: false }, 4, 0.5);
  assert.strictEqual(r.reduced, false);
  assert.strictEqual(r.reducedSize, 4);
  console.log('PASS: no reduction outside blackout');
}

// Minimum size enforced
{
  const r = nb.reducedSize({ inBlackout: true, event: { name: 'NFP' }, timeUntilEvent: 120000 }, 1, 0.5);
  assert.strictEqual(r.reducedSize, 1, 'minimum 1 contract');
  console.log('PASS: minimum size enforced');
}

// ── extraIntentQuestion ───────────────────────────────────────────────────────

{
  const r = nb.extraIntentQuestion({ event: { name: 'NFP' } });
  assert.ok(r.includes('NFP'));
  assert.ok(r.includes('Are you sure'));
  console.log('PASS: extra intent question includes event name');
}

{
  const r = nb.extraIntentQuestion(null);
  assert.strictEqual(r, null);
  console.log('PASS: no question without blackout');
}

console.log('\nAll news-blackout tests passed.');
