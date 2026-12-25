'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ur = require('../user-rulebook');
const today = '2026-11-18';
test('a fresh rulebook resolves every style rule to null', () => {
  const s = ur.resolveCloudStyles({ rulebook: { scalperSame: true, loosenings: [] } }, today);
  assert.equal(s.standard.tradesPerDay, null);
  assert.equal(s.scalper.maxHoldMinutes, null);
  assert.equal(s.standard.lossesInARow, 0);
});
test('scalperSame ignores stored scalper values', () => {
  const raw = { rulebook: { scalperSame: true }, styleRules: { standard: { tradesPerDay: 4 }, scalper: { tradesPerDay: 9 } } };
  assert.equal(ur.resolveCloudStyles(raw, today).scalper.tradesPerDay, 4);
  raw.rulebook.scalperSame = false;
  assert.equal(ur.resolveCloudStyles(raw, today).scalper.tradesPerDay, 4, 'N4c: one set per account; stored scalper values are ignored either way');
});
test('unset rules become off values the checks can never hit', () => {
  const styleValues = ur.resolveCloudStyles({ rulebook: {} }, today).standard;
  const r = ur.applyUnsetOff({ sizeCap: 2, tradesPerDay: 5, cooldownMinutes: 15, maxHoldSeconds: 0, dayStop: { eval: 400 } }, { styleValues, rulebook: {}, firmMaxContracts: null });
  assert.equal(r.sizeCap, ur.OFF); assert.equal(r.tradesPerDay, ur.OFF); assert.equal(r.cooldownMinutes, 0);
  assert.equal(r.maxHoldSeconds, ur.OFF); assert.equal(r.dayStop.eval, ur.OFF); assert.equal(r.giveback.armAtProfit, ur.OFF);
  assert.deepEqual(r.tradeLimit, { eval: ur.OFF, funded: ur.OFF });
  assert.ok(r.notSet.includes('sizeCap') && r.notSet.includes('tradesPerDay'));
});
test('a set rule keeps its value; size off stops at the firm maximum', () => {
  const styleValues = Object.assign(ur.resolveCloudStyles({ rulebook: {} }, today).standard, { tradesPerDay: 4 });
  const r = ur.applyUnsetOff({ tradesPerDay: 4 }, { styleValues, rulebook: {}, firmMaxContracts: 10 });
  assert.equal(r.tradesPerDay, 4); assert.equal(r.sizeCap, 10);
  assert.equal(ur.applyUnsetOff({}, { styleValues, rulebook: { sizeCap: 3 }, firmMaxContracts: 10 }).sizeCap, 3);
});
test('cleanStart runs once', () => {
  const first = ur.cleanStart({ sizeCap: 3, styleRules: { standard: { tradesPerDay: 5 } }, windowRule: false });
  assert.equal(first.changed, true); assert.equal(first.raw.sizeCap, undefined); assert.equal(first.raw.windowRule, false);
  first.raw.rulebook.sizeCap = 2;
  const again = ur.cleanStart(first.raw);
  assert.equal(again.changed, false); assert.equal(again.raw.rulebook.sizeCap, 2);
});
const opts = { todayIST: today, cloud: true, firm: null, nowMs: Date.parse('2026-11-18T06:00:00Z') };
test('cloud: tightening logs nothing, loosening applies now and is logged', () => {
  let { raw, loosened } = ur.saveRulebook({ rulebook: { scalperSame: true, loosenings: [] } }, { standard: { tradesPerDay: 3 } }, opts);
  assert.equal(raw.styleRules.standard.tradesPerDay, 3); assert.equal(loosened.length, 0);
  ({ raw, loosened } = ur.saveRulebook(raw, { standard: { tradesPerDay: 4 }, sizeCap: 2 }, opts));
  assert.equal(raw.styleRules.standard.tradesPerDay, 4); assert.equal(loosened.length, 1);
});
test('clearing a set rule is a loosening and turns it off', () => {
  const start = { rulebook: { scalperSame: true, loosenings: [], sizeCap: 2 }, styleRules: { standard: { tradesPerDay: 3 } } };
  const { raw, loosened } = ur.saveRulebook(start, { sizeCap: null, standard: { tradesPerDay: null } }, opts);
  assert.equal(raw.rulebook.sizeCap, undefined); assert.equal(raw.styleRules.standard.tradesPerDay, undefined);
  assert.equal(loosened.length, 2);
});
test('bad values are refused, nothing saved', () => {
  const start = { rulebook: { scalperSame: true, loosenings: [] } };
  assert.throws(() => ur.saveRulebook(start, { standard: { tradesPerDay: 'abc' } }, opts), /Trades per day/);
  assert.throws(() => ur.saveRulebook(start, { sizeCap: -3 }, opts), /size/i);
  assert.deepEqual(start, { rulebook: { scalperSame: true, loosenings: [] } });
});
test('owner: loosening waits a day, clearing is refused', () => {
  const owner = { sizeCap: 2, styleRules: { standard: { tradesPerDay: 3 } } };
  const r = ur.saveRulebook(owner, { sizeCap: 3, standard: { tradesPerDay: 4 } }, { ...opts, cloud: false });
  assert.equal(r.raw.sizeCap, 2); assert.equal(r.raw.styleRulesPending[0].effectiveDay, '2026-11-19');
  assert.equal(r.raw.rulebook.pending[0].field, 'sizeCap');
  assert.throws(() => ur.saveRulebook(owner, { sizeCap: null }, { ...opts, cloud: false }), /keeps every rule set/);
  assert.equal(ur.settleRulebookPending(r.raw, '2026-11-19').sizeCap, 3);
});
test('counts: this week and today', () => {
  const at = (d) => Date.parse(d + 'T06:00:00Z');
  const l = [{ at: at('2026-11-16') }, { at: at('2026-11-18') }, { at: at('2026-11-18') }, { at: at('2026-11-10') }];
  assert.deepEqual(ur.looseningCounts(l, '2026-11-18'), { week: 3, today: 2 });
});
test('isLooserChange and markSeen', () => {
  assert.equal(ur.isLooserChange('sizeCap', 2, null), true);
  assert.equal(ur.isLooserChange('sizeCap', null, 5), false);
  assert.equal(ur.isLooserChange('giveback.retracePct', 40, 60), true);
  assert.equal(ur.isLooserChange('breakMinutes', 15, 5), true);
  const r = ur.markSeen({}, 5); assert.equal(r.rulebook.seenAt, 5); assert.equal(ur.markSeen(r, 9).rulebook.seenAt, 5);
});
// N4c (2026-11-24): one set per account on a cloud desk. "Different numbers when scalping" no longer splits the styles:
// Scalper mirrors Standard, so turning it off loosens nothing (before, an empty scalper column logged a loosening).
test('cloud (N4c): scalperSame false no longer opens a separate scalper column, so nothing loosens', () => {
  const start = { rulebook: { scalperSame: true, loosenings: [] }, styleRules: { standard: { tradesPerDay: 3 } } };
  const { loosened, raw } = ur.saveRulebook(start, { scalperSame: false }, opts);
  assert.equal(loosened.filter((l) => l.style === 'scalper').length, 0);
  assert.equal(ur.resolveCloudStyles(raw, today).scalper.tradesPerDay, 3);
});
test('cloud: going back to same-as-standard with a looser scalper logs nothing', () => {
  const start = { rulebook: { scalperSame: false, loosenings: [] }, styleRules: { standard: { tradesPerDay: 3 }, scalper: { tradesPerDay: 9 } } };
  const { loosened } = ur.saveRulebook(start, { scalperSame: true }, opts);
  assert.equal(loosened.filter((l) => l.style === 'scalper').length, 0);
});
test('a successful save leaves the caller raw unchanged', () => {
  const start = { rulebook: { scalperSame: true, loosenings: [] }, styleRules: { standard: { tradesPerDay: 3 } } };
  const snap = JSON.parse(JSON.stringify(start));
  ur.saveRulebook(start, { standard: { tradesPerDay: 5 }, sizeCap: 2 }, opts);
  assert.deepEqual(start, snap);
});

// Task 3 fix round 1 (2026-11-18 review).
test('a set day stop applies to both stages (the stage layer no longer sets funded on a cloud desk)', () => {
  const styleValues = { dayStopUsd: 500 };
  const r = ur.applyUnsetOff({ dayStop: { eval: 300, funded: 200 } }, { styleValues, rulebook: {}, firmMaxContracts: null });
  assert.equal(r.dayStop.eval, 500);
  assert.equal(r.dayStop.funded, 500);
  assert.equal(r.notSet.includes('dayStopUsd'), false);
});

test('forex: a size cap in 0.01-lot steps is accepted, a finer one refused; futures stays whole contracts', () => {
  const start = { rulebook: { scalperSame: true, loosenings: [] } };
  const fx = { ...opts, market: 'forex' };
  assert.equal(ur.saveRulebook(start, { sizeCap: 0.5 }, fx).raw.rulebook.sizeCap, 0.5);
  assert.equal(ur.saveRulebook(start, { sizeCap: 2.25 }, fx).raw.rulebook.sizeCap, 2.25);
  assert.throws(() => ur.saveRulebook(start, { sizeCap: 0.005 }, fx), /Max size per trade/);
  assert.throws(() => ur.saveRulebook(start, { sizeCap: 0 }, fx), /Max size per trade/);
  assert.throws(() => ur.saveRulebook(start, { sizeCap: 0.5 }, opts), /whole number/);
  assert.throws(() => ur.saveRulebook(start, { sizeCap: 0.5 }, { ...opts, market: 'futures' }), /whole number/);
});

test('the size floor never sits above the cap: a forex cap under 1 lot can still be traded', () => {
  const fx = ur.applyUnsetOff({ sizeFloor: 2 }, { styleValues: {}, rulebook: { sizeCap: 0.5 }, firmMaxContracts: null, market: 'forex' });
  assert.equal(fx.sizeCap, 0.5);
  assert.ok(fx.sizeFloor <= fx.sizeCap, 'floor ' + fx.sizeFloor + ' under cap ' + fx.sizeCap);
  assert.equal(fx.sizeFloor, 0.01);
  assert.equal(ur.applyUnsetOff({ sizeFloor: 2 }, { styleValues: {}, rulebook: {}, firmMaxContracts: null, market: 'forex' }).sizeFloor, 0.01, 'forex size off: the smallest lot');
  const fut = ur.applyUnsetOff({ sizeFloor: 2 }, { styleValues: {}, rulebook: { sizeCap: 1 }, firmMaxContracts: null });
  assert.equal(fut.sizeFloor, 1, 'futures: a cap of 1 is not blocked by the owner default floor of 2');
});
test('loosenFeedLine: counts then the latest three, newest first, in IST', () => {
  const at = (iso) => Date.parse(iso);
  const l = [
    { at: at('2026-11-18T08:35:00Z'), field: 'tradesPerDay', from: 3, to: 4 },
    { at: at('2026-11-18T03:00:00Z'), field: 'sizeCap', from: 1, to: null },
  ];
  const line = ur.loosenFeedLine(l, '2026-11-18');
  assert.equal(line, 'Rulebook loosenings: 2 this week (2 today).\nYou loosened Trades per day 3 -> 4 at 14:05 IST\nYou loosened Max size per trade 1 -> not set at 08:30 IST');
});
test('loosenFeedLine: nothing when empty, at most three, never an off number', () => {
  assert.equal(ur.loosenFeedLine([], '2026-11-18'), '');
  assert.equal(ur.loosenFeedLine(undefined, '2026-11-18'), '');
  const at = Date.parse('2026-11-18T08:35:00Z');
  const l = [1, 2, 3, 4].map((i) => ({ at: at + i * 60000, field: 'tradesPerDay', from: 1000000000, to: i }));
  const lines = ur.loosenFeedLine(l, '2026-11-18').split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /not set -> 4/);
  assert.doesNotMatch(lines.join(''), /1000000000|Infinity/);
});

// ── Max time in a trade on a forex desk (Anoop, 2026-11-19) ──────────────────
// "the time in a trade keep it max to until market closes in forex desk". 480 minutes is a futures shape — a
// futures session ends and the position is closed out. Forex runs around the clock until the market closes, so
// the ceiling there is the trading day itself: 1440 minutes. Futures keeps its 8 hours.
test('max time in a trade reaches the market close on forex, and stays 8 hours on futures', () => {
  const sr = require('../style-rules');
  assert.equal(sr.fieldMax('maxHoldMinutes', 'futures'), 480);
  assert.equal(sr.fieldMax('maxHoldMinutes', 'forex'), 1440, 'a full forex trading day');
  // Every other field is untouched by the market.
  for (const f of ['tradesPerDay', 'breakMinutes', 'lossesInARow', 'dayStopUsd']) {
    assert.equal(sr.fieldMax(f, 'forex'), sr.FIELDS[f].max, f + ' does not move');
  }
});

test('a forex rulebook accepts a hold up to the market close; futures still refuses past 8 hours', () => {
  const base = { rulebook: { perCard: false } };
  const save = (market, minutes) => ur.saveRulebook(base, { standard: { maxHoldMinutes: minutes } },
    { cloud: true, market, todayIST: '2026-11-19', drawdownUsd: 10000 });
  assert.ok(save('forex', 1440), 'forex takes a full day');
  assert.throws(() => save('forex', 1441), /Max hold/, 'forex still has a ceiling');
  assert.throws(() => save('futures', 600), /Max hold/, 'futures keeps 480');
  assert.ok(save('futures', 480));
});
