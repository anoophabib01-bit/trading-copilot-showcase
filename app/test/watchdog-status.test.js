'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const W = require('../watchdog-status');

const NOW = 1758500000000;
const hb = (ageMs, extra) => Object.assign({ at: NOW - ageMs, pollMs: 45000, pid: 123, healthy: true }, extra || {});

test('a fresh heartbeat is alive', () => {
  const s = W.status(hb(5000), NOW);
  assert.equal(s.state, 'alive');
  assert.equal(s.alive, true);
  assert.equal(s.missedPolls, 0);
});

test('NO heartbeat at all reads as never-run, not as healthy silence', () => {
  for (const v of [null, undefined, {}, { at: null }, 'x']) {
    const s = W.status(v, NOW);
    assert.equal(s.alive, false, JSON.stringify(v));
    assert.equal(s.state, 'absent');
    assert.match(W.describe(s), /NOT RUNNING|not running/);
  }
});

test('one missed poll is LATE, not dead - the distinction a silent watchdog erases', () => {
  const s = W.status(hb(60000), NOW);
  assert.equal(s.state, 'late');
  assert.equal(s.alive, true);
  assert.match(W.describe(s), /late/);
});

test('three missed polls is dead, and the line says supervision is OFF', () => {
  const s = W.status(hb(150000), NOW);
  assert.equal(s.state, 'stale');
  assert.equal(s.alive, false);
  const text = W.describe(s);
  assert.match(text, /NOT RUNNING/);
  assert.match(text, /24x7 supervision is off/);
});

test('a beating watchdog that found the server DOWN still counts as alive', () => {
  const s = W.status(hb(1000, { healthy: false, consecutiveFailures: 2 }), NOW);
  assert.equal(s.alive, true, 'the watchdog is alive; the SERVER is the thing that is down');
  assert.match(s.reason, /server down/);
});

test('the poll interval is honoured, not assumed', () => {
  assert.equal(W.status(hb(90000, { pollMs: 45000 }), NOW).state, 'late', 'two missed polls is late, not yet dead');
  assert.equal(W.status(hb(90000, { pollMs: 600000 }), NOW).state, 'alive');
  assert.equal(W.status(hb(90000, { pollMs: 0 }), NOW).state, 'late', 'a junk interval falls back to 45s');
});

test('a clock that went backwards does not produce a negative age', () => {
  const s = W.status({ at: NOW + 60000, pollMs: 45000 }, NOW);
  assert.equal(s.ageMs, 0);
  assert.equal(s.alive, true);
});

test('thresholds are configurable and cannot be inverted', () => {
  assert.equal(W.settings({ missedPollsBeforeDead: 10 }).missedPollsBeforeDead, 10);
  assert.equal(W.settings({ missedPollsBeforeDead: 0 }).missedPollsBeforeDead, W.DEFAULTS.missedPollsBeforeDead);
  const s = W.settings({ missedPollsBeforeDead: 2, missedPollsBeforeLate: 5 });
  assert.ok(s.missedPollsBeforeLate <= s.missedPollsBeforeDead, 'late can never be later than dead');
});

test('describe never claims protection that is not there', () => {
  for (const v of [null, hb(5000), hb(60000), hb(999999)]) {
    const text = W.describe(W.status(v, NOW));
    assert.ok(!/%/.test(text), text);
    if (W.status(v, NOW).alive === false) assert.match(text, /NOT RUNNING|not running/);
  }
});