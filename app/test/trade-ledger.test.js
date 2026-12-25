'use strict';
// ── trade-ledger.test.js (2026-09-22) ─────────────────────────────────────
// R is the only form in which trades across a whole process can honestly be
// averaged, so the arithmetic that produces it is pinned — especially the rule
// that risk comes from the PLAN and not from the outcome.

const test = require('node:test');
const assert = require('node:assert');
const L = require('../trade-ledger');

const t = (o) => Object.assign({ playbook: 'X', day: 'd1', entry: 100, stop: 90, target: 120, riskPoints: 10, points: 10, contracts: 2 }, o || {});

test('a target hit at a 2R plan is +2R', () => {
  const r = L.buildLedger([t({ points: 20 })]);
  assert.equal(r.trades[0].rMultiple, 2);
  assert.equal(r.trades[0].plannedR, 2);
  assert.equal(r.totals.netR, 2);
});

test('a stopped-out trade is -1R', () => {
  const r = L.buildLedger([t({ points: -10 })]);
  assert.equal(r.trades[0].rMultiple, -1);
  assert.equal(r.totals.netR, -1);
});

test('risk comes from the PLAN, never from how far price moved', () => {
  // Two trades, identical outcome in points, different planned risk.
  const r = L.buildLedger([t({ riskPoints: 10, points: 10 }), t({ riskPoints: 5, points: 10 })]);
  assert.equal(r.trades[0].rMultiple, 1);
  assert.equal(r.trades[1].rMultiple, 2, 'the tighter stop risked less, so the same move is worth more R');
});

test('when the plan has no riskPoints the entry-to-stop distance is used', () => {
  const r = L.buildLedger([{ entry: 100, stop: 94, target: 112, points: 6, day: 'd1' }]);
  assert.equal(r.trades[0].riskPoints, 6);
  assert.equal(r.trades[0].rMultiple, 1);
  assert.equal(r.trades[0].plannedR, 2);
});

test('a row with NO risk figure is kept and marked unmeasured', () => {
  // Dropping it would silently shrink the count — the one number this module
  // exists to keep.
  const r = L.buildLedger([t(), { entry: 100, points: 5, day: 'd2' }]);
  assert.equal(r.totals.count, 2);
  assert.equal(r.totals.measured, 1);
  assert.equal(r.totals.unmeasured, 1);
  assert.equal(r.trades[1].measured, false);
  assert.equal(r.trades[1].rMultiple, null);
});

test('aggregates count wins, losses and scratches separately', () => {
  const r = L.buildLedger([t({ points: 20 }), t({ points: -10 }), t({ points: 0 })]);
  assert.equal(r.totals.wins, 1);
  assert.equal(r.totals.losses, 1);
  assert.equal(r.totals.scratched, 1);
  assert.equal(r.totals.measured, 3);
  assert.equal(r.totals.netR, 1);
});

test('profit factor in R is gross wins over gross losses', () => {
  const r = L.buildLedger([t({ points: 20 }), t({ points: 20 }), t({ points: -10 })]);
  assert.equal(r.totals.grossWinR, 4);
  assert.equal(r.totals.grossLossR, 1);
  assert.equal(r.totals.profitFactorR, 4);
});

test('avgPlannedR reports what the plan ASKED for, for comparison with avgR', () => {
  const r = L.buildLedger([t({ points: 5 }), t({ points: 5 })]);
  assert.equal(r.totals.avgPlannedR, 2);
  assert.equal(r.totals.avgR, 0.5);
});

test('distinct days are counted, not trades', () => {
  const r = L.buildLedger([t({ day: 'd1' }), t({ day: 'd1' }), t({ day: 'd2' })]);
  assert.equal(r.totals.distinctDays, 2);
});

test('an empty ledger reports nulls rather than NaN', () => {
  const r = L.buildLedger([]);
  assert.equal(r.totals.count, 0);
  assert.equal(r.totals.netR, null);
  assert.equal(r.totals.winRate, null);
  assert.equal(r.totals.profitFactorR, null);
  assert.match(L.describeTotals(r.totals), /no trades recorded yet/);
});

test('malformed rows do not throw and do not shrink the count', () => {
  // `null` is not a row at all, so it is filtered. Anything object-shaped IS
  // counted even when unmeasurable — a row that cannot produce an R must still
  // appear in the count, or the total silently understates what was taken.
  const r = L.buildLedger([null, 'x', 42, {}, t()]);
  assert.equal(r.totals.count, 4);
  assert.equal(r.totals.measured, 1);
  assert.equal(r.totals.unmeasured, 3);
});

test('the summary line names the count, the record, the net and the plan', () => {
  const d = L.describeTotals(L.buildLedger([t({ points: 20 }), t({ points: -10 })]).totals);
  assert.match(d, /2 trades/);
  assert.match(d, /1W\/1L/);
  assert.match(d, /net \+1\.00R/);
  assert.match(d, /plan asked 2\.00R/);
});

// ── round trips: counted always, measured only with a real plan (2026-09-22) ──
const RT = { day: '2026-09-22', side: 'LONG', size: 2, entry: 30790.25, exit: 30791 };

test('a round trip with NO plan is counted but stays unmeasured', () => {
  // A broker round trip carries no stop. Inventing a risk figure from what
  // price did would make every trade look like it risked what it earned.
  const r = L.fromRoundTrip(RT);
  assert.equal(r.points, 0.75);
  assert.equal(r.riskPoints, null);
  assert.equal(r.origin, 'anoop');
  const led = L.buildLedger([r]);
  assert.equal(led.totals.count, 1);
  assert.equal(led.totals.measured, 0);
  assert.equal(led.totals.unmeasured, 1);
});

test('a round trip WITH the matched placed order becomes measurable in R', () => {
  // The stop is the plan the app actually held when it opened, not a number
  // derived afterwards.
  const r = L.fromRoundTrip(RT, { stopPrice: 30750.25, targetPrice: 30870.25 });
  assert.equal(r.riskPoints, 40);
  assert.equal(r.origin, 'app');
  // rMultiple, measured and plannedR are computed by buildLedger, not by the
  // converter — fromRoundTrip only produces the raw row.
  const led = L.buildLedger([r]);
  assert.equal(led.trades[0].measured, true);
  assert.ok(Math.abs(led.trades[0].rMultiple - 0.75 / 40) < 1e-12);   // +0.75pt over 40pt risk
  assert.equal(led.trades[0].plannedR, 2);                            // target 80pt away / 40pt risk
});

test('a SHORT round trip measures points in the short direction', () => {
  const r = L.fromRoundTrip({ side: 'SHORT', size: 2, entry: 30000, exit: 29990 });
  assert.equal(r.points, 10);
  assert.equal(r.outcome, 'win');
});

test('the summary says how many of the count are actually SCORED', () => {
  const rows = [
    L.fromRoundTrip(RT, { stopPrice: 30750.25 }),
    L.fromRoundTrip({ day: 'd2', side: 'LONG', size: 2, entry: 100, exit: 101 }),
    L.fromRoundTrip({ day: 'd3', side: 'LONG', size: 2, entry: 100, exit: 99 }),
  ];
  const line = L.describeTotals(L.buildLedger(rows).totals);
  assert.match(line, /3 trades/);
  assert.match(line, /1 scored/);
  assert.match(line, /2 unmeasured/);
});

test('a MIXED count is broken down by origin, never shown as one number', () => {
  const rows = [
    { playbook: 'C-ADX', day: 'd1', entry: 100, stop: 90, target: 120, riskPoints: 10, points: 20, origin: 'machine' },
    L.fromRoundTrip(RT, { stopPrice: 30750.25 }),
    L.fromRoundTrip({ day: 'd3', side: 'LONG', size: 2, entry: 100, exit: 99 }),
  ];
  const led = L.buildLedger(rows);
  assert.deepEqual(led.totals.byOrigin, { machine: 1, app: 1, anoop: 1 });
  const line = L.describeTotals(led.totals);
  assert.match(line, /machine 1/);
  assert.match(line, /app-placed 1/);
  assert.match(line, /yours 1/);
});

test('an unlabelled row is counted as a machine order, not as his', () => {
  const r = L.buildLedger([{ day: 'd1', entry: 100, stop: 90, target: 120, riskPoints: 10, points: 5 }]);
  assert.equal(r.trades[0].origin, 'machine');
});
