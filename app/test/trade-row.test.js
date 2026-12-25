'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const T = require('../trade-row');
const R = require('../scripts/slot-repair');

const goldRow = { t: 1, x: 2, ep: 4233.4, xp: 4230.9, size: 4, pnl: -108, mae: 0, mfe: 26436.6 };

test('price names the instrument when the row does not', () => {
  assert.strictEqual(T.instrumentOf({ ep: 4233.4 }), 'MGC');
  assert.strictEqual(T.instrumentOf({ ep: 30781.38 }), 'MNQ');
  assert.strictEqual(T.instrumentOf({}), null);
});

test('a stored symbol beats the price', () => {
  assert.strictEqual(T.instrumentOf({ symbol: 'MGCZ6', ep: 30000 }), 'MGC');
  assert.strictEqual(T.instrumentOf({ symbol: 'CME_MINI_DL:MNQ1!', ep: 1 }), 'MNQ');
});

test('a hold stored in milliseconds reads as seconds', () => {
  assert.strictEqual(T.holdSeconds({ t: 1790319843000, x: 1790320790000, hold: 947000 }), 947);
});

test('a hold already in seconds is left alone', () => {
  assert.strictEqual(T.holdSeconds({ t: 1790319843000, x: 1790320790000, hold: 947 }), 947);
  assert.strictEqual(T.holdSeconds({ hold: 90 }), 90);
  assert.strictEqual(T.holdSeconds({ hold: null }), null);
});

test('excursions are rounded and impossible ones dropped', () => {
  assert.strictEqual(T.excursion(7.450000000000728), 7.45);
  assert.strictEqual(T.excursion(26436.6), null);
  assert.strictEqual(T.excursion(null), null);
});

test('repairRow never touches the money', () => {
  const { row, changes } = T.repairRow(goldRow);
  assert.strictEqual(row.symbol, 'MGC');
  assert.strictEqual(row.mfe, null);
  assert.deepStrictEqual([row.pnl, row.size, row.t, row.x], [-108, 4, 1, 2]);
  assert.ok(changes.includes('symbol') && changes.includes('mfe'));
});

function tmpData() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slot-repair-'));
  const a = path.join(d, 'accounts', 's4');
  fs.mkdirSync(a, { recursive: true });
  fs.writeFileSync(path.join(a, 'day_trades.json'), JSON.stringify({ '2026-09-30': [goldRow] }));
  fs.writeFileSync(path.join(a, 'balance_ledger.json'), JSON.stringify({ '2026-09-30': { net: -2319.76 } }));
  fs.writeFileSync(path.join(a, 'meta.json'), JSON.stringify({ startBalance: 50000, startedAt: '2026-07-27' }));
  const s = path.join(d, '_snapshots', 's4', 'clean');
  fs.mkdirSync(s, { recursive: true });
  fs.writeFileSync(path.join(s, 'balance_ledger.json'), JSON.stringify({ '2026-10-01': { net: -24.85 } }));
  fs.writeFileSync(path.join(s, 'meta.json'), JSON.stringify({ startBalance: 50000, startedAt: '2026-10-01' }));
  fs.writeFileSync(path.join(s, 'day_trades.json'), JSON.stringify({ '2026-10-01': [{ pnl: 1 }, { pnl: 2 }] }));
  fs.writeFileSync(path.join(s, '_manifest.json'), '{}');
  return d;
}
const ledgerOf = (d) => JSON.parse(fs.readFileSync(path.join(d, 'accounts', 's4', 'balance_ledger.json')));

test('rows: a dry run writes nothing', () => {
  const d = tmpData();
  const before = fs.readFileSync(path.join(d, 'accounts', 's4', 'day_trades.json'), 'utf8');
  const r = R.repairRows(d, 's4', {});
  assert.strictEqual(r.rowsChanged, 1);
  assert.strictEqual(r.applied, false);
  assert.strictEqual(fs.readFileSync(path.join(d, 'accounts', 's4', 'day_trades.json'), 'utf8'), before);
});

test('rows: --apply snapshots first', () => {
  const d = tmpData();
  const r = R.repairRows(d, 's4', { apply: true });
  assert.ok(fs.existsSync(path.join(r.snapshot, 'day_trades.json')));
  const after = JSON.parse(fs.readFileSync(path.join(d, 'accounts', 's4', 'day_trades.json')));
  assert.strictEqual(after['2026-09-30'][0].symbol, 'MGC');
});

test('restore: a dry run reports the balance and changes nothing', () => {
  const d = tmpData();
  const r = R.restoreSlot(d, 's4', 'clean', {});
  assert.strictEqual(r.balance, 49975.15);
  assert.ok(ledgerOf(d)['2026-09-30']);
});

test('restore: --apply without a broker balance is refused', () => {
  const d = tmpData();
  assert.strictEqual(R.restoreSlot(d, 's4', 'clean', { apply: true }).ok, false);
  assert.ok(ledgerOf(d)['2026-09-30']);
});

test('restore: a broker balance that disagrees changes nothing', () => {
  const d = tmpData();
  const r = R.restoreSlot(d, 's4', 'clean', { apply: true, brokerBalance: 49000 });
  assert.strictEqual(r.ok, false);
  assert.ok(ledgerOf(d)['2026-09-30']);
});

test('restore: a matching broker balance restores, and keeps a way back', () => {
  const d = tmpData();
  const r = R.restoreSlot(d, 's4', 'clean', { apply: true, brokerBalance: 49975.15 });
  assert.strictEqual(r.applied, true);
  assert.ok(ledgerOf(d)['2026-10-01']);
  assert.ok(fs.existsSync(path.join(r.snapshotBefore, 'balance_ledger.json')));
  assert.ok(!fs.existsSync(path.join(d, 'accounts', 's4', '_manifest.json')));
});
