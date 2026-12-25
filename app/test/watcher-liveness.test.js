'use strict';
// ── watcher-liveness.test.js (2026-09-22) ─────────────────────────────────
// The code this replaces declared every watcher stale on boot, restarted it for
// nothing, and logged an age of 56 years.

const test = require('node:test');
const assert = require('node:assert');
const W = require('../watcher-liveness');

const NOW = 1790000000000;
const MIN = 60 * 1000;

test('THE BUG: a watcher that has never checked is NOT stale on first sighting', () => {
  // lastCheck undefined is exactly the boot case: Date.now() - 0 used to be
  // ~1.79e12 ms, which is 56 years and over every budget.
  const v = W.livenessVerdict({ lastCheck: undefined, nowMs: NOW, intervalMs: MIN });
  assert.equal(v.stale, false);
  assert.equal(v.measured, false);
  assert.equal(v.ageMs, 0);
  assert.equal(v.firstSeenMs, NOW, 'the caller must be told when waiting began');
});

test('a watcher that NEVER checks is still caught, after its own grace budget', () => {
  const first = W.livenessVerdict({ lastCheck: null, firstSeenMs: NOW, nowMs: NOW, intervalMs: MIN });
  assert.equal(first.stale, false);
  const later = W.livenessVerdict({ lastCheck: null, firstSeenMs: NOW, nowMs: NOW + 3 * MIN + 1, intervalMs: MIN });
  assert.equal(later.stale, true, 'a monitor that never records a check must still go red');
  assert.equal(later.measured, false);
});

test('the grace boundary is the monitor own 3-interval budget', () => {
  assert.equal(W.livenessVerdict({ lastCheck: null, firstSeenMs: NOW, nowMs: NOW + 3 * MIN, intervalMs: MIN }).stale, false);
  assert.equal(W.livenessVerdict({ lastCheck: null, firstSeenMs: NOW, nowMs: NOW + 3 * MIN + 1, intervalMs: MIN }).stale, true);
});

test('a watcher that HAS checked is judged on the real age', () => {
  const fresh = W.livenessVerdict({ lastCheck: NOW - MIN, nowMs: NOW, intervalMs: MIN });
  assert.equal(fresh.stale, false);
  assert.equal(fresh.measured, true);
  assert.equal(fresh.ageMs, MIN);
  assert.equal(W.livenessVerdict({ lastCheck: NOW - 4 * MIN, nowMs: NOW, intervalMs: MIN }).stale, true);
});

test('a real check clears the waiting state so a later gap is measured honestly', () => {
  const v = W.livenessVerdict({ lastCheck: NOW, firstSeenMs: NOW - 10 * MIN, nowMs: NOW, intervalMs: MIN });
  assert.equal(v.measured, true);
  assert.equal(v.firstSeenMs, null);
  assert.equal(v.ageMs, 0);
});

test('an ISO-string lastCheck is accepted as well as a numeric one', () => {
  const iso = W.livenessVerdict({ lastCheck: new Date(NOW - MIN).toISOString(), nowMs: NOW, intervalMs: MIN });
  assert.equal(iso.ageMs, MIN);
  assert.equal(iso.measured, true);
});

test('a missing interval yields no staleness claim at all, rather than a wrong one', () => {
  for (const bad of [null, undefined, 0, -1, 'x']) {
    const v = W.livenessVerdict({ lastCheck: NOW - 999 * MIN, nowMs: NOW, intervalMs: bad });
    assert.equal(v.stale, false, 'intervalMs=' + String(bad));
  }
});

test('the description never prints a fake age for an unmeasured watcher', () => {
  const v = W.livenessVerdict({ lastCheck: null, firstSeenMs: NOW, nowMs: NOW + 5 * MIN, intervalMs: MIN });
  const d = W.describeVerdict('po3', v, MIN);
  assert.match(d, /never completed a check/);
  assert.ok(!/1790077056/.test(d), 'the 56-year line must now be impossible');
});

test('the description reports a real age when there is one', () => {
  const v = W.livenessVerdict({ lastCheck: NOW - 4 * MIN, nowMs: NOW, intervalMs: MIN });
  assert.match(W.describeVerdict('po3', v, MIN), /no check in ~240s, limit 180s/);
});