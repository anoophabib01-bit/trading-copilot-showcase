'use strict';
// ── one vocabulary for "how long", enforced across the surfaces ─────────────
//
// Anoop, 2026-10-02: "I want everything in mins on the app."
//
// duration-mins.js is the vocabulary; this file is what stops the app drifting
// back into four of them. Before today, elapsed time was rendered as "8s ago" on
// the position chip, "3m ago" on the cached chart read, "12 min old" on the
// mechanical staleness line and "4:07" on the countdowns — sometimes two of those
// on one screen, which means converting in your head while a trade is open.
//
// WHAT IS DELIBERATELY NOT CONVERTED, and why this test asserts that too:
// countdown timers that tick second-by-second (mm:ss) and the acknowledgment
// unlock stay as they are. A clock counting down in front of you is not a duration
// being reported, it is a clock — rendering 4:07 as "4 min" would make it look
// frozen for sixty seconds at a time.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(APP, p), 'utf8');
const SERVER = read('server.js');
const INDEX = read('renderer/index.html');
const APPJS = read('renderer/app.js');
const CHIPS = read('renderer/position-guard-chips.js');
const PANEL = read('renderer/in-trade-panel.js');

/** Source with comment-only lines dropped — this file's own prose names the old
 *  formats it removed, and so do the migration comments in the code. */
const code = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*|<!--)/.test(l)).join('\n');

test('the formatter is a single shared module, reachable from both halves', () => {
  // A copy in the renderer would drift from the server's inside a month, and then
  // the chip and the health report would disagree about the same number.
  assert.match(SERVER, /require\('\.\/duration-mins'\)/, 'server.js must use it');
  assert.match(SERVER, /'duration-mins\.js',/, 'and allowlist it for the page');
  assert.match(INDEX, /<script src="\.\.\/duration-mins\.js"><\/script>/, 'the page must load it');

  // Load order: it has to exist before the surfaces that read it. Compared on the
  // SCRIPT TAGS, not on any mention of the filename — index.html also names
  // in-trade-panel.js in the comment beside its mount point, 1,200 lines above
  // where it is actually loaded, which would make this pass or fail for the wrong
  // reason.
  const tag = (f) => INDEX.indexOf('<script src="' + f + '">');
  const tagUp = (f) => INDEX.indexOf('<script src="../' + f + '">');
  const mins = tagUp('duration-mins.js');
  assert.ok(mins > 0, 'the formatter script tag must be present');
  for (const after of ['position-guard-chips.js', 'in-trade-panel.js']) {
    const at = tag(after);
    assert.ok(at > 0, after + ' must be loaded by a script tag');
    assert.ok(mins < at, after + ' must load after the formatter');
  }
});

test('no surface still hand-rolls a seconds age', () => {
  // The pattern that produced "8s ago" in five places. Each one had its own
  // rounding and its own suffix, which is how four vocabularies happen.
  for (const [name, src] of [['renderer/app.js', APPJS], ['server.js', SERVER],
    ['renderer/position-guard-chips.js', CHIPS], ['renderer/in-trade-panel.js', PANEL]]) {
    const hits = (code(src).match(/Math\.round\([^)]*lastReadAgeMs[^)]*\/ 1000\)/g) || []);
    assert.deepStrictEqual(hits, [], name + ' still formats an age by hand: ' + hits.join(', '));
  }
});

test('no surface still renders an age as a bare "Nm ago"', () => {
  // "3m ago" next to "12 min old" was the worst of it: same unit, two spellings.
  for (const [name, src] of [['renderer/app.js', APPJS], ['renderer/in-trade-panel.js', PANEL]]) {
    assert.ok(!/\+ 'm ago'/.test(code(src)), name + " still uses the bare 'm ago' form");
  }
});

test('the mins vocabulary reaches the surfaces he actually reads', () => {
  assert.match(code(APPJS), /function minsFmt\(/, 'app.js needs the helper');
  assert.match(code(APPJS), /function minsAgo\(/);
  assert.match(code(APPJS), /minsFmt\(mechAgeMs\)/, 'the chart-staleness line must use it');
  assert.match(code(APPJS), /minsAgo\(res\.ageMs\)/, 'and the cached-read line');
  assert.match(code(PANEL), /root\.DurationMins/, 'the IN TRADE panel must use it');
  assert.match(code(CHIPS), /root\.DurationMins/, 'and the guard chips');
  assert.match(code(SERVER), /durationMins\.fmt\(/, 'and the health report');
});

test('every surface falls back rather than breaking if the module did not load', () => {
  // These are a live trading app's surfaces. A formatter that fails to load must
  // cost a nicer string, never the panel — the same rule the guard chips follow
  // ("a chip must never break the page").
  assert.match(code(APPJS), /window\.DurationMins\)/, 'app.js must guard the global');
  assert.match(code(APPJS), /Math\.round\(n \/ 60000\) \+ ' min'/, 'and have an inline fallback');
  assert.match(code(PANEL), /root\.DurationMins \?/, 'the panel must guard it');
  assert.match(code(CHIPS), /root\.DurationMins &&/, 'so must the chips');
});

test('SUB-MINUTE AGES KEEP THEIR SECONDS — the assertion that protects the money', () => {
  // The oversize guard's staleness bound is 20s (4 x the 5s position watch) and the
  // IN TRADE panel's is 16s. A guard blind for 18 seconds rendered as "0 min ago"
  // is indistinguishable from one that read the account this instant, and that is
  // precisely the 2026-09-30 failure: an empty positions table read as a flat
  // account, 10/8/8-lot positions past a cap of 4, -$1,298.40.
  const D = require('../duration-mins.js');
  assert.strictEqual(D.ago(18 * 1000), '18s ago');
  assert.notStrictEqual(D.ago(18 * 1000), '0 min ago');
  assert.strictEqual(D.fmt(20 * 1000), '20s');

  // And the bounds themselves are still sub-minute, so the exception is still
  // needed. If either is ever raised past a minute this test should be revisited
  // rather than silently keep a special case nothing uses.
  assert.match(SERVER, /const OVERSIZE_STALE_READ_MS = 4 \* TV_POSITION_WATCH_MS;/);
  assert.match(SERVER, /const TV_POSITION_WATCH_MS = 5000;/);
  assert.match(PANEL, /var STALE_MS = 16000;/);
});

test('a tick-by-tick countdown is left alone', () => {
  // mm:ss is not a duration being reported, it is a clock running in front of him.
  // Rendered as "4 min" it would appear frozen for a minute at a time, and the
  // whole point of a countdown is that it visibly moves.
  assert.match(APPJS, /const mmss = ms =>/, 'the mm:ss countdown must survive');
  assert.match(APPJS, /Math\.ceil\(remaining \/ 1000\) \+ 's/,
    'the acknowledgment unlock counts down in seconds and should stay that way');
});

test('minutes stay minutes well past an hour', () => {
  // The thing that makes this "everything in mins" rather than "a nicer duration
  // formatter". Every rule a long hold is judged against — the time stop, the
  // cooldown, the session window — is written in minutes, so a 177-minute position
  // must read as 177 min and not as 2h 57m.
  const D = require('../duration-mins.js');
  assert.strictEqual(D.fmt(95 * 60000), '95 min');
  assert.strictEqual(D.fmt(177 * 60000), '177 min');
  assert.ok(!/\dh/.test(D.fmt(177 * 60000)), 'no hour form may creep in');
  // Past a day the day count is ADDED, not substituted.
  assert.match(D.fmt(26 * 3600000), /^1,560 min \(1 day\)$/);
});
