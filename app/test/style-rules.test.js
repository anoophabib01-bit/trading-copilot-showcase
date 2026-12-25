'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sr = require('../style-rules');

test('the two styles start at the agreed limits', () => {
  assert.equal(sr.DEFAULT_STYLES.standard.tradesPerSession, 3);
  assert.equal(sr.DEFAULT_STYLES.standard.tradesPerDay, 5);
  assert.equal(sr.DEFAULT_STYLES.standard.dayStopUsd, 400);
  assert.equal(sr.DEFAULT_STYLES.scalper.tradesPerSession, 5);
  assert.equal(sr.DEFAULT_STYLES.scalper.tradesPerDay, 10);
  assert.equal(sr.DEFAULT_STYLES.scalper.breakAfterLossOnly, true);
  assert.equal(sr.DEFAULT_STYLES.scalper.lossesInARow, 3);
});

test('a fresh rules file resolves to the defaults', () => {
  const s = sr.resolveStyles({}, '2026-11-03');
  assert.deepEqual(s.standard, sr.DEFAULT_STYLES.standard);
  assert.deepEqual(s.scalper, sr.DEFAULT_STYLES.scalper);
});

test('tightening a rule applies at once', () => {
  const r = sr.applyChange({}, 'standard', 'tradesPerDay', 4, { todayIST: '2026-11-03' });
  assert.equal(r.appliedNow, true);
  assert.equal(sr.resolveStyles(r.raw, '2026-11-03').standard.tradesPerDay, 4);
});

test('loosening a rule waits for the next trading day', () => {
  const r = sr.applyChange({}, 'standard', 'tradesPerDay', 7, { todayIST: '2026-11-03' });
  assert.equal(r.appliedNow, false);
  assert.equal(r.effectiveDay, '2026-11-04');
  assert.equal(sr.resolveStyles(r.raw, '2026-11-03').standard.tradesPerDay, 5);
  assert.equal(sr.resolveStyles(r.raw, '2026-11-04').standard.tradesPerDay, 7);
});

test('a bigger day stop is loosening, a smaller one is tightening', () => {
  assert.equal(sr.applyChange({}, 'standard', 'dayStopUsd', 500, { todayIST: '2026-11-03' }).appliedNow, false);
  assert.equal(sr.applyChange({}, 'standard', 'dayStopUsd', 300, { todayIST: '2026-11-03' }).appliedNow, true);
});

test('turning off the losses-in-a-row stop counts as loosening', () => {
  const r = sr.applyChange({}, 'scalper', 'lossesInARow', 0, { todayIST: '2026-11-03' });
  assert.equal(r.appliedNow, false);
});

test('values are kept inside each field range', () => {
  const r = sr.applyChange({}, 'standard', 'tradesPerSession', 0, { todayIST: '2026-11-03' });
  assert.equal(r.value, sr.FIELDS.tradesPerSession.min);
});

test('a day stop can never exceed the firm drawdown', () => {
  const r = sr.applyChange({}, 'standard', 'dayStopUsd', 5000, { todayIST: '2026-11-03', firm: { drawdown: 1000 } });
  assert.equal(r.value, 1000);
});

test('an unknown style or field is refused', () => {
  assert.throws(() => sr.applyChange({}, 'swing', 'tradesPerDay', 3, { todayIST: '2026-11-03' }));
  assert.throws(() => sr.applyChange({}, 'standard', 'leverage', 3, { todayIST: '2026-11-03' }));
});

test('a later change to the same field replaces the pending one', () => {
  const a = sr.applyChange({}, 'standard', 'tradesPerDay', 7, { todayIST: '2026-11-03' });
  const b = sr.applyChange(a.raw, 'standard', 'tradesPerDay', 4, { todayIST: '2026-11-03' });
  assert.equal(b.appliedNow, true);
  assert.equal(sr.resolveStyles(b.raw, '2026-11-04').standard.tradesPerDay, 4);
});

test('each agent maps to a style', () => {
  assert.equal(sr.styleForAgent('jessi'), 'standard');
  assert.equal(sr.styleForAgent('debate'), 'standard');
  assert.equal(sr.styleForAgent('scalper'), 'scalper');
});

test('the rules overlay sets the numbers every guard reads', () => {
  const out = sr.overlayActiveStyle({ dayStop: { eval: 1000, funded: 200 }, tradesPerSession: 10 }, 'standard', sr.resolveStyles({}, '2026-11-03'));
  assert.equal(out.tradesPerSession, 3);
  assert.equal(out.tradesPerDay, 5);
  assert.equal(out.dayStop.eval, 400);
  assert.equal(out.dayStop.funded, 200);
  assert.equal(out.perTradeMaxLoss, 100);
  assert.equal(out.maxHoldSeconds, 1800);
  assert.equal(out.style, 'standard');
});

// Forex desk audit (2026-11-16), Anoop's decision B10: a forex desk starts from firm-based limits, not the futures
// numbers ("24 of 5 trades: 19 past your day limit. Close the platform." on a forex day). Day stop = half the
// firm's daily loss limit; per-trade stop = a tenth of the day stop; a break only after a loss; and no trade-count,
// session or hold cap until the trader sets one (the fields' own maximums, so every guard keeps working unchanged).
test('defaultsFor: futures is the existing table; forex is firm-based', () => {
  const S = require('../style-rules');
  assert.deepStrictEqual(S.defaultsFor('futures', 3000), S.DEFAULT_STYLES);
  assert.deepStrictEqual(S.defaultsFor(undefined), S.DEFAULT_STYLES);
  const fx = S.defaultsFor('forex', 3000); // FTMO 1-Step 100K: 3% = $3,000
  for (const style of S.STYLES) {
    assert.deepStrictEqual(fx[style], {
      tradesPerSession: 50, tradesPerDay: 100, dayStopUsd: 1500, perTradeStopUsd: 150,
      breakMinutes: 15, breakAfterLossOnly: true, maxHoldMinutes: 480, lossesInARow: 0,
    }, style);
  }
  assert.equal(S.defaultsFor('forex', 5000).standard.dayStopUsd, 2500);
  assert.equal(S.defaultsFor('forex', 20000).standard.dayStopUsd, 5000, 'never above the field maximum');
  const none = S.defaultsFor('forex', null).standard; // no firm chosen yet
  assert.equal(none.dayStopUsd, 400);
  assert.equal(none.perTradeStopUsd, 40);
  assert.equal(none.tradesPerDay, 100);
});

test('resolveStyles takes the market\'s defaults; the trader\'s own change still wins', () => {
  const S = require('../style-rules');
  const fx = S.defaultsFor('forex', 3000);
  assert.equal(S.resolveStyles({}, '2026-11-16', fx).standard.tradesPerDay, 100);
  assert.equal(S.resolveStyles({ styleRules: { standard: { tradesPerDay: 8 } } }, '2026-11-16', fx).standard.tradesPerDay, 8);
  assert.equal(S.resolveStyles({}, '2026-11-16').standard.tradesPerDay, 5, 'no defaults given: the futures table, as before');
});

test('the server composes forex rules from the forex defaults and skips the futures stage clamp', () => {
  const fs = require('node:fs'), path = require('node:path');
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(s, /function styleDefaults\(\) \{/);
  // 2026-11-18 one rulebook: the owner app's styles still resolve against styleDefaults(); a cloud desk resolves its rulebook.
  assert.match(s, /: styleRules\.resolveStyles\(raw, tradingDayStampIST\(Date\.now\(\)\), styleDefaults\(\)\);/);
  assert.match(s, /styleRules\.overlayActiveStyle\(merged, mode, styles\);/);
  // 2026-12-17 violation accumulator: forex path now applies hardening before returning
  assert.match(s, /forexDayTiers\(rulesForSlot\(merged, slot\)\)/);
});
