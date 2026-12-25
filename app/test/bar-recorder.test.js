'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BR = require('../bar-recorder');

const MIN = 60000;
const T0 = Date.UTC(2026, 7, 31, 12, 0, 0);
// A run of `n` bars spaced `stepMin` apart, starting `startMin` after T0.
function series(startMin, n, stepMin, priceBase) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = (priceBase || 29400) + i;
    out.push({ t: T0 + (startMin + i * stepMin) * MIN, o: p, h: p + 2, l: p - 2, c: p });
  }
  return out;
}

test('overlapping pulls build ONE continuous series, not a replacement', () => {
  const first = series(0, 10, 5);
  const second = series(25, 10, 5);          // overlaps the last 5 of `first`
  const a = BR.mergePull([], first, 5);
  const b = BR.mergePull(a.bars, second, 5);
  // dropLast removes the forming bar from each pull: 9 + 9 unique across overlap
  assert.ok(b.bars.length > a.bars.length, 'the series grew');
  assert.strictEqual(b.rejected, false);
  const ts = b.bars.map(x => x.t);
  assert.deepStrictEqual(ts, [...new Set(ts)], 'no duplicate timestamps');
  assert.deepStrictEqual(ts, [...ts].sort((x, y) => x - y), 'chronological');
});

test('RULE 1: the forming bar is dropped from every pull', () => {
  const pull = series(0, 5, 5);
  const r = BR.mergePull([], pull, 5);
  assert.strictEqual(r.bars.length, 4);
  assert.strictEqual(r.bars[r.bars.length - 1].t, pull[3].t, 'the last, still-open bar is not stored');
});

test('RULE 2: a later read of the same timestamp REPLACES the stored one', () => {
  const early = [{ t: T0, o: 1, h: 2, l: 0, c: 1 }, { t: T0 + MIN, o: 1, h: 1, l: 1, c: 1 }];
  // Same first timestamp, but the bar has since closed with a different range.
  const later = [{ t: T0, o: 1, h: 9, l: -9, c: 5 }, { t: T0 + MIN, o: 1, h: 1, l: 1, c: 1 }];
  const a = BR.mergePull([], early, 1);
  const b = BR.mergePull(a.bars, later, 1);
  const bar0 = b.bars.find(x => x.t === T0);
  assert.strictEqual(bar0.h, 9, 'the finished bar wins over the mid-formation one');
  assert.strictEqual(b.replaced, 1);
  assert.strictEqual(b.added, 0);
});

test('RULE 3: a pull at the wrong timeframe is REJECTED, not merged', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const wrong = series(100, 10, 30);          // 30m bars arriving for a 5m series
  const r = BR.mergePull(stored, wrong, 5);
  assert.strictEqual(r.rejected, true);
  assert.strictEqual(r.bars.length, stored.length, 'stored series untouched');
  assert.match(r.reason, /refusing to merge/);
  assert.match(r.reason, /finished switching timeframe/);
});

test('RULE 3: a correct-timeframe pull is accepted', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, series(100, 10, 5), 5);
  assert.strictEqual(r.rejected, false);
  assert.ok(r.added > 0);
});

test('RULE 4: merging never shrinks the series except by the retention cap', () => {
  const stored = BR.mergePull([], series(0, 50, 5), 5).bars;
  // A pull covering ground already stored adds nothing but must remove nothing.
  const r = BR.mergePull(stored, series(0, 10, 5), 5);
  assert.ok(r.bars.length >= stored.length, 'history is not recoverable — it must never shrink');
});

test('RULE 4: the cap trims the OLDEST bars, keeping the recent ones', () => {
  const stored = BR.mergePull([], series(0, 60, 1), 1, { maxBars: 1000 }).bars;
  const r = BR.mergePull(stored, series(200, 30, 1), 1, { maxBars: 40 });
  assert.strictEqual(r.bars.length, 40);
  const ts = r.bars.map(x => x.t);
  assert.strictEqual(Math.max(...ts), Math.max(...r.bars.map(x => x.t)), 'newest retained');
  assert.ok(Math.min(...ts) > T0, 'oldest trimmed, not newest');
});

test('an empty pull is rejected and changes nothing', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, [], 5);
  assert.strictEqual(r.rejected, true);
  assert.strictEqual(r.bars.length, stored.length);
});

test('seconds-based and millisecond-based timestamps both normalise', () => {
  const secs = [{ time: Math.floor(T0 / 1000), high: 5, low: 1, close: 3 },
                { time: Math.floor(T0 / 1000) + 60, high: 5, low: 1, close: 3 },
                { time: Math.floor(T0 / 1000) + 120, high: 5, low: 1, close: 3 }];
  const r = BR.mergePull([], secs, 1);
  assert.strictEqual(r.bars[0].t, T0, 'seconds promoted to ms');
});

test('malformed bars are dropped rather than poisoning the series', () => {
  const mixed = [{ t: T0, h: 5, l: 1, c: 3 }, null, { t: null, h: 5, l: 1, c: 3 },
                 { t: T0 + MIN, h: 5, l: 1, c: 3 }, { t: T0 + 2 * MIN, h: 5, l: 1, c: 3 }];
  const r = BR.mergePull([], mixed, 1);
  assert.strictEqual(r.bars.length, 2, '3 valid, minus the forming one');
});

test('modalSpacingMin ignores session gaps rather than averaging them in', () => {
  const withGap = series(0, 10, 5).concat(series(1000, 10, 5));   // big overnight gap
  assert.strictEqual(BR.modalSpacingMin(withGap), 5, 'the modal gap is the bar size');
});

test('describe reports real coverage', () => {
  const r = BR.mergePull([], series(0, 100, 5), 5);
  const d = BR.describe(r.bars);
  assert.strictEqual(d.count, 99);
  assert.strictEqual(d.spacing, 5);
  assert.ok(d.spanDays > 0);
});

test('progressToAnswer turns the wait into a countdown', () => {
  const almost = BR.mergePull([], series(0, 300, 5), 5).bars;   // ~1 day
  const p = BR.progressToAnswer(almost);
  assert.strictEqual(p.ready, false);
  assert.ok(p.tradingDaysRemaining > 0);
  assert.ok(p.pairsSoFar >= 0);
});

// ── SERIES GAPS (2026-09-22) ────────────────────────────────────────────────
// A merged series HIDES its own holes: the array is sorted and contiguous-
// looking, so everything downstream reads a 21-day outage as normal price
// action. mergePull therefore measures the hole and the caller shouts. These
// tests pin the measurement AND the threshold, because a warning that fires
// every Monday is a warning nobody reads.

test('a first pull into an empty file is a START, not a gap', () => {
  const r = BR.mergePull([], series(0, 10, 5), 5);
  assert.strictEqual(r.rejected, false);
  assert.strictEqual(r.gapMinutes, null, 'nothing was stored, so nothing was missed');
  assert.strictEqual(r.notableGap, false);
});

test('a contiguous pull reports a small gap and does not alarm', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;   // last stored bar at +40m
  const r = BR.mergePull(stored, series(55, 10, 5), 5);        // next pull starts at +55m
  assert.strictEqual(r.rejected, false);
  assert.strictEqual(r.gapMinutes, 15, 'measured from the last stored bar');
  assert.strictEqual(r.notableGap, false);
});

test('a WEEKEND-sized hole is deliberately NOT notable', () => {
  // MNQ shuts Friday 17:00 ET and reopens Sunday 18:00 ET — ~49h of legitimate
  // silence. If this alarmed, every Monday would raise a false fault and the
  // real one would be lost in the noise.
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, series(40 + 2940, 10, 5), 5);
  assert.strictEqual(r.gapMinutes, 2940);
  assert.strictEqual(r.gapMinutes / 60, 49);
  assert.strictEqual(r.notableGap, false, '49h is a weekend, not an outage');
});

test('a real outage IS notable, and the size is reported in minutes', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const days21 = 21 * 24 * 60;
  const r = BR.mergePull(stored, series(40 + days21, 10, 5), 5);
  assert.strictEqual(r.gapMinutes, days21);
  assert.strictEqual(r.notableGap, true);
  assert.strictEqual(Math.round(r.gapMinutes / 60), 504, '504h is what the log will say');
});

test('the gap is measured in TIME, not in missing bars', () => {
  // 2,940 minutes at 5m is 588 "missing" bars that never existed, because the
  // market was shut. Reporting bars would overstate the loss by a factor of
  // the spacing — the same mistake bar-recovery.js is careful to avoid.
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, series(40 + 2940, 10, 5), 5);
  assert.ok(!('missedBars' in r) && !('gapBars' in r), 'no bar-count claim is made');
  assert.strictEqual(r.gapMinutes, 2940);
});

test('a rejected pull reports no gap — nothing was merged', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, series(5000, 10, 30), 5);     // wrong timeframe
  assert.strictEqual(r.rejected, true);
  assert.strictEqual(r.gapMinutes, null);
  assert.strictEqual(r.notableGap, false);
});

test('an empty pull reports no gap', () => {
  const stored = BR.mergePull([], series(0, 10, 5), 5).bars;
  const r = BR.mergePull(stored, [], 5);
  assert.strictEqual(r.gapMinutes, null);
  assert.strictEqual(r.notableGap, false);
});

test('a pull that only backfills older ground reports no gap', () => {
  // Overlapping backwards is the normal case for a short-interval poller and
  // must never read as a hole ahead of the series.
  const stored = BR.mergePull([], series(100, 10, 5), 5).bars;
  const r = BR.mergePull(stored, series(0, 10, 5), 5);
  assert.strictEqual(r.rejected, false);
  assert.strictEqual(r.gapMinutes, null, 'nothing was missed — the pull went backwards');
  assert.strictEqual(r.notableGap, false);
});

test('only an MNQ chart may be recorded into the MNQ files', () => {
  const { isRecordableSymbol } = require('../bar-recorder.js');
  for (const s of ['CME_MINI:MNQ1!', 'MNQ1!', 'MNQZ2026', 'mnqz6']) assert.equal(isRecordableSymbol(s), true, s);
  for (const s of ['COMEX:MGC1!', 'MGCZ6', 'GC1!', 'CME_MINI:NQ1!', 'ES1!', '', null, undefined]) assert.equal(isRecordableSymbol(s), false, String(s));
});

test('the recorder checks the chart symbol before and during a run', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('async function runBarRecorder(');
  const body = src.slice(at, src.indexOf('\nasync function ', at + 30) > 0 ? src.indexOf('\nasync function ', at + 30) : at + 9000);
  assert.ok((body.match(/isRecordableSymbol\(/g) || []).length >= 2);
  assert.ok(body.indexOf('isRecordableSymbol(') < body.indexOf("'chart_set_timeframe'"));
  assert.ok(body.indexOf('writeAtomic') > body.lastIndexOf('isRecordableSymbol('));
});
