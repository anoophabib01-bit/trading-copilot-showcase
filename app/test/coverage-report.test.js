'use strict';
// ── coverage-report.test.js (2026-09-22) ───────────────────────────────────
// The daily coverage line is the only thing standing between "the archive is
// growing" and "the archive stopped three weeks ago and nobody noticed". These
// tests pin the two judgements it makes — what counts as a USABLE day, and
// whether the number moved since yesterday — plus the real 15m archive shape,
// so a regression in the counting shows up here rather than in a study built
// on a short dataset six weeks from now.

const { test } = require('node:test');
const assert = require('node:assert');
const CR = require('../coverage-report');

function days(counts, startDay) {
  return counts.map(function (bars, i) {
    const d = String((startDay || 1) + i);
    return { day: '2026-09-' + (d.length < 2 ? '0' + d : d), bars: bars };
  });
}

test('a day below 60% of a session is NOT a usable day', () => {
  const s = CR.summariseTf('15', days([92, 55, 54, 8]));   // 15m full = 92 bars
  assert.strictEqual(s.dayFiles, 4);
  assert.strictEqual(s.usableDays, 1, 'only the 92-bar day is a session');
  assert.strictEqual(s.partialDays, 3);
});

test('exactly 60% counts as usable — the boundary is inclusive', () => {
  const s = CR.summariseTf('15', days([56]));             // 56/92 = 60.9%
  assert.strictEqual(s.usableDays, 1);
  const s2 = CR.summariseTf('15', days([55]));            // 55/92 = 59.8%
  assert.strictEqual(s2.usableDays, 0);
});

test('raw bar totals are reported but are NOT the score', () => {
  // Six fragments carry more bars than one real session would, which is exactly
  // how a thin dataset reads as a fat one if you count bars.
  const s = CR.summariseTf('15', days([40, 40, 40, 8, 8, 8]));
  assert.strictEqual(s.totalBars, 144);
  assert.strictEqual(s.usableDays, 0, '144 bars across six fragments is ZERO usable days');
});

test('median and session percentage describe a typical day', () => {
  const s = CR.summariseTf('15', days([92, 92, 80, 78, 8]));
  assert.strictEqual(s.medianBars, 80);
  assert.strictEqual(s.medianPct, 87);
});

test('median is the standard median, and null on no data', () => {
  assert.strictEqual(CR.median([1, 2, 3, 4]), 3);   // (2+3)/2 -> 3 after rounding
  assert.strictEqual(CR.median([10, 20]), 15);
  assert.strictEqual(CR.median([]), null);
});

test('daysToTarget and weeksToTarget turn the wait into a countdown', () => {
  const s = CR.summariseTf('15', days(new Array(10).fill(92)), { targetDays: 60 });
  assert.strictEqual(s.usableDays, 10);
  assert.strictEqual(s.daysToTarget, 50);
  assert.strictEqual(s.weeksToTarget, 10);
  assert.strictEqual(s.ready, false);
});

test('reaching the target flips ready and stops the countdown', () => {
  const s = CR.summariseTf('15', days(new Array(60).fill(92)), { targetDays: 60 });
  assert.strictEqual(s.daysToTarget, 0);
  assert.strictEqual(s.weeksToTarget, 0);
  assert.strictEqual(s.ready, true);
});

test('over-target does not go negative', () => {
  const s = CR.summariseTf('15', days(new Array(75).fill(92)), { targetDays: 60 });
  assert.strictEqual(s.daysToTarget, 0);
  assert.strictEqual(s.ready, true);
});

test('an unknown timeframe reports no percentage instead of guessing one', () => {
  const s = CR.summariseTf('7', days([100, 100]));
  assert.strictEqual(s.fullSessionBars, null);
  assert.strictEqual(s.medianPct, null);
  assert.strictEqual(s.usableDays, 0, 'a timeframe with no yardstick cannot claim a usable day');
});

test('growth is measured against the previous report, not remembered', () => {
  const prev = CR.build({ '15': days(new Array(8).fill(92)) }, { at: '2026-09-21' });
  const now = CR.build({ '15': days(new Array(10).fill(92), 1) }, { at: '2026-09-22', previous: prev });
  const t = now.timeframes[0];
  assert.strictEqual(t.usableDays, 10);
  assert.strictEqual(t.daysGained, 2);
  assert.strictEqual(t.barsGained, 184);
});

test('with no previous report the delta is null, not zero', () => {
  const now = CR.build({ '15': days([92]) }, { at: '2026-09-22' });
  assert.strictEqual(now.timeframes[0].daysGained, null);
  assert.strictEqual(now.timeframes[0].barsGained, null);
  assert.strictEqual(CR.headline(now, '15').includes('(±0)'), false,
    'an unknown delta must not be rendered as "no change" — those mean different things');
});

test('a stall renders as ±0, which is the alarm', () => {
  const prev = CR.build({ '15': days(new Array(10).fill(92)) }, { at: '2026-09-21' });
  const now = CR.build({ '15': days(new Array(10).fill(92)) }, { at: '2026-09-22', previous: prev });
  assert.strictEqual(now.timeframes[0].daysGained, 0);
  assert.ok(CR.headline(now, '15').includes('(±0)'));
});

test('the headline leads with the focus timeframe and carries the others compactly', () => {
  const rep = CR.build({ '1': days([1380]), '5': days([276]), '15': days(new Array(10).fill(92)) }, { at: '2026-09-22' });
  const line = CR.headline(rep, '15');
  assert.ok(line.indexOf('15m 10/60') > -1, line);
  assert.ok(line.includes('1m 1/60'), line);
  assert.ok(line.includes('5m 1/60'), line);
  assert.strictEqual(line.split('\n').length, 1, 'the headline must be ONE line');
});

test('the headline says READY once a timeframe has enough days', () => {
  const rep = CR.build({ '15': days(new Array(60).fill(92)) }, { at: '2026-09-22' });
  assert.ok(CR.headline(rep, '15').includes('READY to study'));
});

test('an empty archive says so plainly rather than showing zeros as progress', () => {
  assert.ok(CR.headline(CR.build({}, { at: '2026-09-22' }), '15').includes('nothing recorded yet'));
  assert.strictEqual(CR.headline(null, '15').includes('nothing recorded yet'), true);
});

test('the real 2026-09-22 15m archive shape yields 10 usable days of 15', () => {
  // Measured from DATA/bars/archive/mnq/15 on 2026-09-22. Pinned because this
  // is the actual starting point of the playbook-D dataset.
  const measured = [40, 8, 76, 92, 81, 16, 8, 92, 79, 78, 92, 122, 8, 92, 72];
  const s = CR.summariseTf('15', days(measured, 4));
  assert.strictEqual(s.dayFiles, 15);
  assert.strictEqual(s.usableDays, 10);
  assert.strictEqual(s.partialDays, 5);
  // 78, not 79. The first reading of this came from a PowerShell one-liner using
  // [int]($rows.Count/2), which banker's-rounds 7.5 UP to 8 and so picked the 9th
  // value of 15. The true median is the 8th. Recorded because the wrong number
  // looked entirely plausible and agreed with itself.
  assert.strictEqual(s.medianBars, 78);
  assert.strictEqual(s.medianPct, 84.8);
});

test('FULL_SESSION_BARS is the single yardstick, shared with archive-health', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const health = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'archive-health.js'), 'utf8');
  assert.ok(health.includes("require('../coverage-report')"),
    'archive-health.js must take the yardstick from here, or the manual report and the daily line will disagree');
});

test('the body explains the two facts a reader needs to act on it', () => {
  const rep = CR.build({ '15': days(new Array(10).fill(92)) }, { at: '2026-09-22' });
  const b = CR.body(rep);
  assert.ok(b.includes('60%'), 'the usability rule must be stated, not implied');
  assert.ok(b.toLowerCase().includes('cannot be re-fetched'), 'and why missing a stretch matters');
});
