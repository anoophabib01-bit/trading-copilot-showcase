'use strict';
// ── one vocabulary for "how long" ───────────────────────────────────────────
//
// Anoop, 2026-10-02: "I want everything in mins on the app."
//
// The app said it four ways, sometimes on one screen: "8s ago" on the position-read
// chip, "3m ago" on the cached chart read, "12 min old" on the mechanical staleness
// line, "4:07" on the countdowns, and five more Math.round(x/1000)+'s' in the health
// report. Reading two of those side by side means converting in your head while a
// trade is open.
//
// ── THE ASSERTION THAT MATTERS MOST ────────────────────────────────────────
// Minutes everywhere would have made the most important surface LESS honest.
// OVERSIZE_STALE_READ_MS is 20 seconds and the IN TRADE panel's STALE_MS is 16 —
// both sub-minute, because a positions read older than ~20s means the oversize
// guard is judging an account that has already moved. That is the failure that let
// 10, 8 and 8-lot positions past a cap of 4 on 2026-09-30 and cost -$1,298.40.
//
// Rendered as minutes alone, a guard blind for 18 seconds reads "0 min ago" — which
// is indistinguishable from one that read the account this instant. So under a
// minute this says the seconds, and the test below is the one that keeps it that
// way.

const { test } = require('node:test');
const assert = require('node:assert');
const D = require('../duration-mins.js');

const MIN = 60 * 1000;

test('a sub-minute age keeps its seconds — the blind-guard signal must survive', () => {
  // THE 2026-09-30 CASE. 18 seconds is past OVERSIZE_STALE_READ_MS (20s is the
  // bound, and the chip sums the server's read age with the time since the
  // broadcast, so 18s of reported age is already alarming). If this rounded to
  // "0 min" the chip would read exactly like a healthy one.
  assert.strictEqual(D.fmt(18 * 1000), '18s');
  assert.strictEqual(D.ago(18 * 1000), '18s ago');
  assert.strictEqual(D.fmt(20 * 1000), '20s');
  assert.notStrictEqual(D.fmt(18 * 1000), '0 min');

  // And the deliberate opposite, for surfaces where nothing sub-minute is judged.
  assert.strictEqual(D.fmt(18 * 1000, { subMinute: 'floor' }), '<1 min');
  assert.notStrictEqual(D.fmt(18 * 1000, { subMinute: 'floor' }), '0 min',
    'even the coarse form must never print "0 min" for a real age');
});

test('minutes are the unit from one minute upward', () => {
  assert.strictEqual(D.fmt(MIN), '1 min');
  assert.strictEqual(D.fmt(75 * 1000), '1 min', '75s rounds to the minute');
  assert.strictEqual(D.fmt(20 * MIN), '20 min');
  assert.strictEqual(D.fmt(25 * MIN), '25 min');
  // NOT "1h 35m". He asked for minutes, and every rule a 95-minute hold is judged
  // against — the time stop, the cooldown, the session window — is written in
  // minutes already.
  assert.strictEqual(D.fmt(95 * MIN), '95 min');
  assert.strictEqual(D.fmt(177 * MIN), '177 min', 'the real 177-minute position from the ledger');
});

test('past a day the minutes stay the reported figure, with the days added', () => {
  // A 1,560-minute number is not readable as a duration on its own, so the day
  // count is ADDED. Substituting it would be answering a different question than
  // the one the app was asked.
  assert.strictEqual(D.fmt(26 * 60 * MIN), '1,560 min (1 day)');
  assert.strictEqual(D.fmt(50 * 60 * MIN), '3,000 min (2 days)');
  assert.match(D.fmt(26 * 60 * MIN), /^1,560 min/, 'the minutes come first');
});

test('thousands grouping does not depend on the host locale', () => {
  // toLocaleString() on this machine renders some numbers with Indian grouping
  // (9,44,54), so a duration would read as a different number depending on where
  // the app runs. Grouped by hand, in threes, always.
  assert.strictEqual(D.fmt(1000 * MIN), '1,000 min');
  assert.strictEqual(D.fmt(12345 * MIN), '12,345 min (8 days)');
});

test('"just now" is a real answer, and zero is not an age', () => {
  assert.strictEqual(D.fmt(0), 'just now');
  assert.strictEqual(D.fmt(900), 'just now');
  assert.strictEqual(D.ago(900), 'just now', 'not "just now ago"');
  assert.strictEqual(D.fmt(1000), '1s');
});

test('absent is null, never a zero duration', () => {
  // The rule every state in this app follows. A surface with no reading must render
  // nothing rather than "just now", which would claim a freshness it has not got.
  for (const bad of [null, undefined, NaN, Infinity, -Infinity, 'x', {}]) {
    assert.strictEqual(D.fmt(bad), null, String(bad) + ' must be null');
    assert.strictEqual(D.ago(bad), null);
  }
  // A never-stamped timestamp is not an age either.
  assert.strictEqual(D.since(0, 1000), null, '0 means never stamped');
  assert.strictEqual(D.since(null, 1000), null);
  assert.strictEqual(D.sinceAgo(0, 1000), null);
});

test('a negative age is clamped, not printed as a countdown', () => {
  // Clock disagreement between the server stamp and the client is real. "-3 min"
  // reads as time remaining, which is the opposite of what it means.
  assert.strictEqual(D.fmt(-5 * MIN), 'just now');
  assert.strictEqual(D.since(2000, 1000), 'just now', 'a stamp in the future is not negative age');
});

test('since() measures from a stamp with an injectable clock', () => {
  // No internal clock: every caller passes the time. That is what makes staleness
  // testable at an exact age instead of by waiting.
  const now = 1_000_000_000;
  assert.strictEqual(D.since(now - 20 * MIN, now), '20 min');
  assert.strictEqual(D.sinceAgo(now - 20 * MIN, now), '20 min ago');
  assert.strictEqual(D.since(now - 18 * 1000, now), '18s');
});

test('remaining() distinguishes "due" from "no age"', () => {
  // A remaining time of zero means DUE; an age of zero means just happened. Folding
  // the two would make a countdown read as a freshness.
  assert.strictEqual(D.remaining(0), 'now');
  assert.strictEqual(D.remaining(-1), 'now');
  assert.strictEqual(D.remaining(500), 'now', 'sub-second remaining is "now", not "just now"');
  assert.strictEqual(D.remaining(4 * MIN), '4 min');
  assert.strictEqual(D.remaining(45 * 1000), '45s');
  assert.strictEqual(D.remaining(null), null);
});

test('it is UMD, so the renderer and the server say this the same way', () => {
  // The whole point of one vocabulary is that both halves share it. A copy in the
  // renderer would drift from the server's within a month.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'duration-mins.js'), 'utf8');
  assert.match(src, /root\.DurationMins = factory\(\)/, 'must attach to a browser global');
  assert.match(src, /module\.exports = factory\(\)/, 'and export for the server');
  // Pure: no clock, no io. since() takes nowMs for exactly this reason.
  assert.ok(!/require\(/.test(src.replace(/^[\s\S]*?\(function \(root, factory\)/, '')),
    'the module body must require nothing');
  assert.ok(!/Date\.now\(\)/.test(src.split('function since(')[0]),
    'nothing before since() may read the clock');
});
