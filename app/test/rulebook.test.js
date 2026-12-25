'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rb = require('../rulebook');
const sr = require('../style-rules');

const IST = 5.5 * 3600e3;
const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return Date.UTC(2026, 10, 3, h, m) - IST; };
const windows = [{ name: 'London', startMin: 13 * 60 + 30, endMin: 15 * 60 }, { name: 'NY', startMin: 19 * 60, endMin: 21 * 60 }];
const pack = { firm: 'Lucid Trading', product: 'LucidFlex 25K Evaluation', drawdown: { type: 'end-of-day-trailing', amount: 1000 }, profitTarget: 1250, maxContracts: 20, consistency: { pct: 40 }, startBalance: 25000 };

function build(rows, extra) {
  return rb.buildRulebook(Object.assign({
    styles: sr.resolveStyles({}, '2026-11-03'), pending: [], activeStyle: 'standard', pack,
    risk: { balance: 24900, floor: 24000 }, rows, windows, nowMs: at('19:40'),
  }, extra || {}));
}

test('firm rules are locked and carry live figures', () => {
  const r = build([]);
  const dd = r.firm.find((f) => f.key === 'drawdown');
  assert.equal(dd.locked, true);
  assert.equal(dd.value, 1000);
  assert.equal(dd.live, 900);
  assert.equal(r.firm.find((f) => f.key === 'profitTarget').live, 1350);
});

test('each style counts only its own trades', () => {
  const rows = [
    { entryAt: at('19:05'), pnl: -36, size: 2, style: 'standard' },
    { entryAt: at('19:20'), pnl: 20, size: 1, style: 'scalper' },
    { entryAt: at('19:30'), pnl: -10, size: 1, style: 'scalper' },
  ];
  const r = build(rows);
  assert.equal(r.styles.standard.today.trades, 1);
  assert.equal(r.styles.scalper.today.trades, 2);
  assert.equal(r.styles.standard.today.pnl, -36);
  assert.equal(r.styles.scalper.today.pnl, 10);
  assert.equal(r.combined.trades, 3);
  assert.equal(r.combined.pnl, -26);
  assert.equal(r.combined.maxSize, 2);
});

test('a trade with no style counts as Standard', () => {
  assert.equal(build([{ entryAt: at('19:05'), pnl: 5, size: 1 }]).styles.standard.today.trades, 1);
});

test('session counts only the current window', () => {
  const rows = [
    { entryAt: at('14:00'), pnl: 5, size: 1, style: 'standard' },
    { entryAt: at('19:10'), pnl: 5, size: 1, style: 'standard' },
  ];
  const r = build(rows);
  assert.equal(r.styles.standard.today.sessionTrades, 1);
  assert.equal(r.session.name, 'NY');
});

test('outside every window there is no current session', () => {
  const r = build([], { nowMs: at('10:30') });
  assert.equal(r.session, null);
  assert.equal(r.styles.standard.today.sessionTrades, 0);
});

test('a pending change shows on its rule', () => {
  const r = build([], { pending: [{ style: 'standard', field: 'tradesPerDay', value: 7, effectiveDay: '2026-11-04' }] });
  const f = r.styles.standard.fields.find((x) => x.field === 'tradesPerDay');
  assert.equal(f.value, 5);
  assert.deepEqual(f.pending, { value: 7, effectiveDay: '2026-11-04' });
});

test('unknown P&L is left out of the money totals, not counted as zero', () => {
  const r = build([{ entryAt: at('19:05'), pnl: null, pnlUnknown: true, size: 1, style: 'standard' }]);
  assert.equal(r.styles.standard.today.trades, 1);
  assert.equal(r.styles.standard.today.pnlUnknown, 1);
});

test('no pack and no risk still builds, with the figures marked unknown', () => {
  const r = build([], { pack: null, risk: null });
  assert.equal(r.firm.length, 0);
  assert.equal(r.firmKnown, false);
});

test('the Rulebook carries the firm facts it was given, and none when there are none', () => {
  const facts = [{ topic: 'payout', text: 'x', source: 'https://example.test', checkedOn: '2026-11-03' }];
  assert.deepEqual(build([], { firmFacts: facts }).firmFacts, facts);
  assert.deepEqual(build([]).firmFacts, []);
});
