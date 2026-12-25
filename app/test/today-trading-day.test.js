// node --test test/today-trading-day.test.js
// T1 (found 2026-11-23 by forex-check run at 02:10 IST): the screen's Today keyed trades by the IST calendar date while
// the day record files them by trading day (dayRollup.tradingDayKey: 18:00 New York for futures, broker midnight for
// forex). Between 00:00 IST and the rollover, Today read 0 trades / $0 while the trader was trading.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState } = require('../pp-state.js');

function deskWith(dayKey) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-today-'));
  const acct = path.join(dir, 'accounts', 's1');
  fs.mkdirSync(acct, { recursive: true });
  const trade = { t: Date.parse('2026-11-22T20:30:00Z'), x: Date.parse('2026-11-22T20:33:00Z'), side: 'LONG', size: 3, pnl: -63.54, g: 'A', flags: [] };
  fs.writeFileSync(path.join(acct, 'day_trades.json'), JSON.stringify({ [dayKey]: [trade] }));
  fs.writeFileSync(path.join(acct, 'gr_history.json'), JSON.stringify([{ date: dayKey, pnl: -63.54, n: 1, peak: 0, worst: -63.54 }]));
  return { dir, cfg: { acctSlots: [{ id: 's1', name: 'Test 50K', size: '50k' }], activeSlotId: 's1' } };
}

function at(iso, fn) {
  const real = Date.now;
  Date.now = () => Date.parse(iso);
  try { return fn(); } finally { Date.now = real; }
}

test('after midnight IST, Today still shows the trading day the trades were filed under', () => {
  // 20:40 UTC = 02:10 IST on 23 Nov; the US futures session started 22 Nov 18:00 New York, so its trading day is 22 Nov.
  const { dir, cfg } = deskWith('2026-11-22');
  const st = at('2026-11-22T20:40:00Z', () => buildPpState(dir, cfg, {}));
  assert.equal(st.today.n, 1);
  assert.equal(st.today.pnl, -64); // a futures desk shows whole dollars
});

test('in the daytime Today and the calendar day agree, as before', () => {
  const { dir, cfg } = deskWith('2026-11-23');
  const st = at('2026-11-23T06:00:00Z', () => buildPpState(dir, cfg, {}));
  assert.equal(st.today.n, 1);
});

test('a trade from the previous trading day is not counted as today after the rollover', () => {
  // 23:30 UTC 22 Nov = 05:00 IST 23 Nov, after the 04:30 IST rollover: the 22 Nov trading day is over.
  const { dir, cfg } = deskWith('2026-11-22');
  const st = at('2026-11-22T23:30:00Z', () => buildPpState(dir, cfg, {}));
  assert.equal(st.today.n, 0);
});
