'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSituationCard } = require('../situation-card');

const IST = 5.5 * 3600e3;
const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return Date.UTC(2026, 10, 3, h, m) - IST; };

const rulebook = {
  activeStyle: 'standard',
  session: null,
  firmName: 'Lucid Trading · LucidFlex 25K Evaluation',
  firm: [
    { key: 'drawdown', live: 960 }, { key: 'profitTarget', live: 1290 },
    { key: 'maxContracts', value: 20 }, { key: 'consistency', value: 40 },
  ],
  combined: { trades: 3, pnl: 24 },
  styles: {
    standard: {
      fields: [
        { field: 'tradesPerSession', value: 3 }, { field: 'tradesPerDay', value: 5 }, { field: 'dayStopUsd', value: 400 },
        { field: 'perTradeStopUsd', value: 100 }, { field: 'breakMinutes', value: 15 }, { field: 'maxHoldMinutes', value: 30 },
      ],
      today: { trades: 1, sessionTrades: 0, pnl: -36 },
    },
    scalper: { fields: [], today: { trades: 2, sessionTrades: 0, pnl: 60 } },
  },
};
const windows = [{ name: 'London', startMin: 13 * 60 + 30, endMin: 15 * 60 }, { name: 'NY', startMin: 20 * 60, endMin: 22 * 60 }];
const rows = [{ t: at('14:05'), side: 'SHORT', size: 2, pnl: -36, flags: ['no-stop'], style: 'standard' }];

function card(extra) {
  return buildSituationCard(Object.assign({ nowMs: at('14:42'), rulebook, windows, rows, positions: [], nextNews: null, mode: 'eval', balance: 25960 }, extra || {}));
}

test('the card carries account, room, target and the active rules in a few lines', () => {
  const c = card();
  assert.match(c, /LucidFlex 25K Evaluation/);
  assert.match(c, /EVAL/);
  assert.match(c, /\$25,960/);
  assert.match(c, /\$960 to the floor/);
  assert.match(c, /\$1,290 to the target/);
  assert.match(c, /Standard rules/);
  assert.match(c, /3 a session, 5 a day/);
  assert.match(c, /day stop \$400/);
});

test('today shows trades by style, net and the room left on the day stop', () => {
  const c = card();
  assert.match(c, /3 trades/);
  assert.match(c, /Standard 1, Scalper 2/);
  assert.match(c, /net \+\$24/);
  assert.match(c, /\$364 left on the Standard day stop/);
});

test('the last trade, its flags and the break are stated', () => {
  const c = card();
  assert.match(c, /Last trade 14:05 IST, out 37 min ago: SHORT 2, −\$36, flags no-stop/);
  assert.match(c, /break is over/i);
  assert.match(card({ nowMs: at('14:12') }), /break: 8 min left/i);
});

test('the window line says which is open, or the next one', () => {
  assert.match(card({ rulebook: { ...rulebook, session: { name: 'London', startMin: 810, endMin: 900 } } }), /London window is open \(13:30–15:00 IST\)/);
  assert.match(card({ nowMs: at('16:00') }), /No window open\. Next: NY 20:00–22:00 IST/);
});

test('an open position says whether it has a stop', () => {
  assert.match(card({ positions: [{ symbol: 'MNQZ6', side: 'LONG', size: 2, hasStop: true, stopPrice: 28110, holdSec: 240 }] }), /LONG 2 MNQZ6, stop at 28110, held 4 min/);
  assert.match(card({ positions: [{ symbol: 'MNQZ6', side: 'LONG', size: 2, hasStop: false, holdSec: 60 }] }), /LONG 2 MNQZ6, NO STOP/);
  assert.match(card(), /Position: flat/);
});

test('news is shown when known and missing data is said plainly, never invented', () => {
  assert.match(card({ nextNews: { title: 'CPI', atMs: at('18:00') } }), /Next news: CPI at 18:00 IST, in 3h 18m/);
  const bare = buildSituationCard({ nowMs: at('14:42') });
  assert.match(bare, /no firm selected/i);
  assert.match(bare, /Position: unknown/);
  assert.doesNotMatch(bare, /undefined|NaN/);
});

test('the card stays small', () => {
  const c = card({ nextNews: { title: 'CPI', atMs: at('18:00') }, note: 'Wait for the 5M close. One trade, then walk away.' });
  assert.ok(c.length < 1600, 'card is ' + c.length + ' chars');
});

// 2026-11-03: the full brain warned in 17 of 20 answers that the app and the
// broker disagreed; the lean brain once, because the card did not say so.
test('a broker mismatch is on the card with both numbers and what to do', () => {
  const c = card({ verification: { verdict: 'mismatch', failed: ['trade count', 'contracts'], checks: [
    { status: 'fail', name: 'trade count', detail: 'app 3, broker 2' },
    { status: 'fail', name: 'contracts', detail: 'app 5, broker 8' },
    { status: 'pass', name: 'P&L', detail: 'ok' },
  ] } });
  assert.match(c, /Broker check: the app and the broker DISAGREE on trade count \(app 3, broker 2\), contracts \(app 5, broker 8\)/);
  assert.match(c, /tell him plainly/i);
  assert.match(c, /read the broker panel/i);
});

test('a verified day says so, and an unreadable broker says the numbers are unconfirmed', () => {
  assert.match(card({ verification: { verdict: 'verified', checks: [] } }), /Broker check: matches the broker/);
  assert.match(card({ verification: { verdict: 'unverified', checks: [] } }), /Broker check: could not read the broker.*unconfirmed/);
  assert.doesNotMatch(card(), /Broker check/);
});

// 2026-11-03 live recheck: the break was counted from the ENTRY, so it ended
// about one hold-time too early. It runs from the exit.
test('the break after a trade counts from the exit, not the entry', () => {
  const r = [{ t: at('15:36'), x: at('15:39'), side: 'LONG', size: 1, pnl: -26, flags: [], style: 'standard' }];
  const c = card({ rows: r, nowMs: at('15:43') });
  assert.match(c, /Last trade 15:36–15:39 IST/);
  assert.match(c, /Break: 11 min left/);
});
