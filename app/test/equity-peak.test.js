'use strict';
// ── equity-peak.test.js (2026-09-29) ───────────────────────────────────────
// The high-water mark an intraday-trailing account's floor is made of.
//
// Two tests here are the safety properties, and they are the reason the module
// is written the way it is:
//   "a bad read can NEVER lower the peak" — the peak IS the floor on an
//   intraday account, so a dropped poll that lowered it would hand the trader
//   headroom they do not have.
//   "the peak survives a trading-day rollover" — everything in the live feed is
//   wiped at the IST rollover, and this number must not be, because a high
//   touched three weeks ago still sets today's floor.

const { test } = require('node:test');
const assert = require('node:assert');

const ep = require('../equity-peak.js');
const firmRules = require('../firm-rules.js');
const firmPacks = require('../firm-packs.js');

// ── resolving one poll into equity ─────────────────────────────────────────

test('net liq is preferred — it is the number the firm liquidates against', () => {
  const r = ep.resolveEquity({ netLiq: 50800, balance: 50000, openPnl: 800 });
  assert.strictEqual(r.equity, 50800);
  assert.strictEqual(r.source, 'netLiq');
});

test('balance + open P&L reconstructs equity when net liq is absent', () => {
  const r = ep.resolveEquity({ balance: 50000, openPnl: 800 });
  assert.strictEqual(r.equity, 50800);
  assert.strictEqual(r.source, 'balance+open');
});

test('a bare balance is accepted ONLY when the account is known flat', () => {
  // With a position open, balance alone is not equity. Accepting it would
  // understate the peak, and an understated peak is an understated floor.
  assert.strictEqual(ep.resolveEquity({ balance: 50000 }).equity, null);
  assert.strictEqual(ep.resolveEquity({ balance: 50000, flat: true }).equity, 50000);
});

test('garbage resolves to nothing rather than to zero', () => {
  assert.strictEqual(ep.resolveEquity({ netLiq: NaN }).equity, null);
  assert.strictEqual(ep.resolveEquity({ netLiq: null, balance: null }).equity, null);
  assert.strictEqual(ep.resolveEquity({}).equity, null);
  assert.strictEqual(ep.resolveEquity(null).equity, null);
});

// ── the fold ───────────────────────────────────────────────────────────────

test('the starting balance seeds the peak', () => {
  const s = ep.emptyPeakState(50000);
  assert.strictEqual(s.peakEquity, 50000, 'the account has by definition been worth its start');
});

test('the peak rises with unrealised profit and HOLDS when it is given back', () => {
  // The whole point. A trade runs +$800 and gives it all back; the peak keeps
  // the $800 because the firm's floor does.
  let s = ep.emptyPeakState(50000);
  s = ep.foldEquitySample(s, { netLiq: 50300, atMs: 1 });
  s = ep.foldEquitySample(s, { netLiq: 50800, atMs: 2 });
  s = ep.foldEquitySample(s, { netLiq: 50000, atMs: 3 });
  assert.strictEqual(s.peakEquity, 50800, 'the peak must not follow the equity back down');
  assert.strictEqual(s.lastEquity, 50000, 'but the current equity is still reported honestly');
  assert.strictEqual(s.peakAt, 2, 'and the peak remembers when it happened');
});

test('SAFETY: a bad read can NEVER lower the peak, and is counted', () => {
  let s = ep.emptyPeakState(50000);
  s = ep.foldEquitySample(s, { netLiq: 51000, atMs: 1 });
  const before = s.peakEquity;
  s = ep.foldEquitySample(s, { netLiq: NaN, atMs: 2 });
  s = ep.foldEquitySample(s, {}, 3);
  s = ep.foldEquitySample(s, null);
  assert.strictEqual(s.peakEquity, before, 'a dropped poll must leave the floor exactly where it was');
  assert.strictEqual(s.rejected, 3, 'a quiet feed must be visible, not merely harmless');
  assert.strictEqual(s.samples, 1);
});

test('the fold never mutates the state it was given', () => {
  const a = ep.emptyPeakState(50000);
  const b = ep.foldEquitySample(a, { netLiq: 52000, atMs: 1 });
  assert.strictEqual(a.peakEquity, 50000, 'the input state was mutated');
  assert.strictEqual(b.peakEquity, 52000);
});

test('SAFETY: the peak survives a trading-day rollover', () => {
  // tvBrokerFeedState is wiped at the IST rollover. This number must not be:
  // a high touched on an earlier day still sets today's floor.
  let s = ep.emptyPeakState(50000);
  s = ep.foldAll(s, [{ netLiq: 52400, atMs: 1 }, { netLiq: 51000, atMs: 2 }]);
  const persisted = JSON.parse(JSON.stringify(s));   // what the store writes and reads back
  const nextDay = ep.foldEquitySample(persisted, { netLiq: 50200, atMs: 100 });
  assert.strictEqual(nextDay.peakEquity, 52400, 'yesterday’s high still sets today’s floor');
});

test('foldAll is just repeated folding, in order', () => {
  const one = ep.foldAll(ep.emptyPeakState(50000), [
    { netLiq: 50500, atMs: 1 }, { netLiq: 51200, atMs: 2 }, { netLiq: 50900, atMs: 3 },
  ]);
  assert.strictEqual(one.peakEquity, 51200);
  assert.strictEqual(one.samples, 3);
});

// ── seeding ────────────────────────────────────────────────────────────────

test('seedPeak only ever RAISES the peak', () => {
  const s = ep.foldEquitySample(ep.emptyPeakState(50000), { netLiq: 51000, atMs: 1 });
  assert.strictEqual(ep.seedPeak(s, 53000).peakEquity, 53000, 'a higher known high must be adopted');
  assert.strictEqual(ep.seedPeak(s, 49000).peakEquity, 51000, 'a lower "correction" must be refused');
  assert.strictEqual(ep.seedPeak(s, null).peakEquity, 51000);
});

// ── confidence ─────────────────────────────────────────────────────────────

test('a cold record says so rather than presenting a floor as authoritative', () => {
  const c = ep.peakConfidence(ep.emptyPeakState(50000));
  assert.strictEqual(c.warmedUp, false);
  assert.match(c.reason, /sample/);
});

test('a warmed-up record reports its reject rate', () => {
  let s = ep.emptyPeakState(50000);
  for (let i = 0; i < 25; i++) s = ep.foldEquitySample(s, { netLiq: 50000 + i, atMs: i });
  s = ep.foldEquitySample(s, {});
  const c = ep.peakConfidence(s);
  assert.strictEqual(c.warmedUp, true);
  assert.strictEqual(c.samples, 25);
  assert.strictEqual(c.rejected, 1);
  assert.ok(c.rejectRate > 0 && c.rejectRate < 0.05);
});

// ── the whole point: it unblocks the intraday floor ────────────────────────

test('END TO END: the recorder supplies exactly what the intraday branch refused without', () => {
  const pack = firmPacks.loadPack('tpt-pro-25k');
  assert.ok(pack, 'the TPT pack did not load');

  // Before: firm-rules refuses, and names what it needs.
  const refused = firmRules.resolveDrawdown({ pack: pack, liveBalance: 25500 });
  assert.strictEqual(refused.floor, null);
  assert.deepStrictEqual(refused.needs, ['peakEquity']);

  // The recorder watches the firm's OWN worked example: $25,000 account, a
  // trade whose unrealised profit reaches $1,000, then closed for +$500.
  let peak = ep.emptyPeakState(25000);
  peak = ep.foldAll(peak, [
    { netLiq: 25000, atMs: 1 },
    { netLiq: 26000, atMs: 2 },          // unrealised +1000 — the high
    { netLiq: 25500, atMs: 3 },          // closed +500
  ]);
  assert.strictEqual(peak.peakEquity, 26000);

  // After: the floor is computable, and matches what Take Profit Trader says.
  const got = firmRules.resolveDrawdown({ pack: pack, liveBalance: 25500, peakEquity: peak.peakEquity });
  assert.strictEqual(got.floor, 24500, "the firm's own example puts the minimum at 24,500");
  assert.strictEqual(got.headroom, 1000, "and the trader 1,000 away from it");
});

test('END TO END: the same session on an EOD pack keeps the give-back as headroom', () => {
  // The identical price action on an end-of-day account leaves the floor alone,
  // which is the difference the app could not previously express.
  const eod = firmPacks.loadPack('topstep-50k-combine');
  const r = firmRules.resolveDrawdown({ pack: eod, dailyNets: [], liveBalance: 50000 });
  assert.strictEqual(r.floor, 48000, 'an intraday high does not move an EOD floor');
});
