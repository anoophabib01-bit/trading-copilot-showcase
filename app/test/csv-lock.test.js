'use strict';
// R8 (2026-11-24): Sync with NinjaTrader's rows locked the trading day against the live fold (core/csv-lock.js).
const { test } = require('node:test');
const assert = require('node:assert');
const { csvLocked } = require('../core/csv-lock');

// The 8 Sim101 trades of 24 Nov (trades table, UTC), as the desk's record holds them.
const T = (o, c, size, pnl) => ({ t: Date.parse('2026-11-24T' + o + 'Z'), x: Date.parse('2026-11-24T' + c + 'Z'), size, pnl });
const DAY = [T('06:33:04', '06:33:22', 1, 10.5), T('06:44:15', '06:49:08', 19, 153), T('06:49:12', '06:49:39', 12, 50), T('06:49:39', '06:49:51', 11, 89),
  T('11:52:04', '11:52:33', 3, 81.5), T('11:54:11', '12:00:45', 3, -93.5), T('12:15:03', '12:18:19', 16, -346.5), T('12:24:42', '12:25:14', 10, -207)];

test('csv lock: rows from Sync with NinjaTrader no longer lock the day; a real CSV import still does', () => {
  const synced = DAY.slice(0, 4).map((r) => ({ ...r, pnlBasis: 'gross', source: 'nt-journal' })); // importRowsIntoSlot(…, 'nt-journal')
  assert.equal(csvLocked(synced), false, 'the 24 Nov morning: four synced trades locked the whole day');
  assert.equal(csvLocked([{ ...DAY[0], pnlBasis: 'gross', source: 'csv' }]), true, 'the broker CSV import');
  assert.equal(csvLocked([{ ...DAY[0], source: 'csv-import' }]), true);
  assert.equal(csvLocked([{ ...DAY[0], pnlBasis: 'gross' }]), true, 'a legacy CSV row with no source');
  assert.equal(csvLocked([{ ...DAY[0], pnlBasis: null, source: null }]), false, 'a live row');
  assert.equal(csvLocked(null), false);
});

test('wiring: the live writer asks csv-lock', () => {
  const s = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(s.includes("const _csvLocked = require('./core/csv-lock').csvLocked(_dayRows);"));
});
