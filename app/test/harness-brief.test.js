'use strict';
// One brain, Phase G (2026-11-26): the AI assistant reads the harness. harness-brief.js turns the harness's own lines and
// closed trades (what the bridge holds: two days, this desk's market) into her brief, the read_harness tool's answer,
// and the facts of her three moments. Facts only, in the harness's own words: nothing is judged a second time here.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const B = require('../harness-brief');

const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'harness-lines-habib22-2026-11-23-to-25.json'), 'utf8'));
const LINES = FX.rows.map((r) => Object.fromEntries(FX.fields.map((f, i) => [f, r[i]])));
const T = (trade_id, pnl, closed_at, over = {}) => ({ account: 'Sim101', day: closed_at.slice(0, 10), trade_id, key: 'MNQ 12-26', side: 'Long', opened_at: closed_at, closed_at, max_qty: '1', adds: 0, pnl: String(pnl), pnl_basis: 'realized_delta', currency: null, ...over });
const TRADES = [
  T('MNQ 12-26@2026-11-24T12:15:03.301Z', -347, '2026-11-24T12:18:20Z', { max_qty: '6' }),
  T('MNQ 12-26@2026-11-24T12:24:42.519Z', -63, '2026-11-24T12:25:10Z', { max_qty: '10' }),
  T('MNQ 12-26@2026-11-25T12:48:35.160Z', 920, '2026-11-25T12:48:50.837Z', { max_qty: '130' }),
  T('MNQ 12-26@2026-11-25T13:13:09.936Z', 162.5, '2026-11-25T13:13:26.799Z', { max_qty: '78' }),
  T('MNQ 12-26@2026-11-25T18:08:54.115Z', -354.5, '2026-11-25T18:35:43.675Z', { side: 'Short' }),
];
const NOW = Date.parse('2026-11-25T19:00:00Z');

test('accountDay: one account\'s lines and closes of one trading day, oldest first, with the day and payout lines apart', () => {
  const v = B.accountDay({ lines: LINES, trades: TRADES, account: 'Sim101', day: '2026-11-25' });
  assert.equal(v.closes.length, 3);
  assert.equal(v.pnl, 728);
  assert.equal(v.dayLine, 'Today: held 3, slipped 6. Trades outside your rules: +$981. Trades inside your rules: +$15.');
  assert.equal(v.payoutLine, null);
  assert.ok(v.lines.every((l) => l.account === 'Sim101' && l.day === '2026-11-25' && l.code !== 'day'));
  assert.ok(v.lines.every((l, i) => i === 0 || v.lines[i - 1].at <= l.at), 'oldest first');
  assert.equal(B.accountDay({ lines: LINES, trades: TRADES, account: '53089657@ICMarketsSC-Demo', day: '2026-11-25' }).lines.length, 0);
});

test('brief: the harness record for the AI assistant, open account first, other accounts as one line each, never contradicted', () => {
  const s = B.brief({ lines: LINES, trades: TRADES, account: 'Sim101', day: '2026-11-25', nowMs: NOW });
  assert.match(s, /^## HARNESS RECORD/);
  assert.match(s, /the desk chat already shows these lines/i);
  assert.match(s, /Open account: Sim101\. Today: 3 closed trades, \+\$728\./);
  assert.match(s, /Today: held 3, slipped 6\. Trades outside your rules: \+\$981\. Trades inside your rules: \+\$15\./);
  assert.match(s, /- 6h 11m ago \[rule broken\] Size 130 on MNQ 12-26\. Your max size is 2\. That is 5 in the last 7 days\./);
  assert.match(s, /- 50m ago \[noted\] No stop on this position\./);
  assert.ok(s.split('\n').filter((l) => l.startsWith('- ')).length <= 15, 'at most 15 lines of the open account');
  // Another account with lines today gets one line; none here today, so the brief says so.
  assert.match(s, /Other accounts today: none with harness lines\./);
  const both = B.brief({ lines: [...LINES, { account: 'APEX-2', day: '2026-11-25', trade_id: 'a1', code: 'revenge', level: 'hit', text: 'Opened 1 min after a $80 loss.', at: '2026-11-25T14:00:00Z' }], trades: TRADES, account: 'Sim101', day: '2026-11-25', nowMs: NOW });
  assert.match(both, /Other accounts today: APEX-2: 1 line, 1 rule broken\./);
  assert.match(B.brief({ lines: [], trades: [], account: 'Sim101', day: '2026-11-26', nowMs: NOW }), /Open account: Sim101\. Today: no closed trades yet\. No harness lines yet today\./);
});

test('readHarness: the tool\'s answer for any account of this desk\'s market; another market or an unknown account is refused plainly', () => {
  const r = B.readHarness({ lines: LINES, trades: TRADES, account: 'Sim101', day: '2026-11-24', nowMs: NOW, accounts: ['Sim101', 'LFE02565903500001'] });
  assert.equal(r.account, 'Sim101');
  assert.equal(r.day, '2026-11-24');
  assert.deepStrictEqual(r.closes.map((c) => c.pnl), [-347, -63]);
  assert.equal(r.dayLine, 'Today: held 1, slipped 3. Trades outside your rules: -$611. Trades inside your rules: +$291. Plan: broken.');
  assert.ok(r.lines.length > 0 && r.lines.every((l) => typeof l.text === 'string' && ['rule broken', 'held', 'noted', 'close to a limit'].includes(l.kind)));
  assert.deepStrictEqual(B.readHarness({ lines: LINES, trades: TRADES, account: 'APEX-9', day: '2026-11-24', nowMs: NOW, accounts: ['Sim101'] }), { error: 'APEX-9 is not one of the accounts this desk reads. Accounts here: Sim101.' });
  assert.match(B.readHarness({ lines: [], trades: [], account: '', day: '2026-11-24', nowMs: NOW, accounts: ['Sim101'] }).error, /Name the account/);
});

test('carriedOver: the last session\'s day line of the account; else its newest repeat line; else nothing (silent when unsure)', () => {
  assert.equal(B.carriedOver({ lines: LINES, account: 'Sim101', today: '2026-11-26' }), 'Last session: held 3, slipped 6. Trades outside your rules: +$981. Trades inside your rules: +$15.');
  const noDay = LINES.filter((l) => l.code !== 'day');
  assert.equal(B.carriedOver({ lines: noDay, account: 'Sim101', today: '2026-11-26' }), 'Last session: Down $55 on this trade. Your per-trade stop is $50. That is 6 in the last 7 days.');
  assert.equal(B.carriedOver({ lines: LINES, account: 'APEX-9', today: '2026-11-26' }), null);
  assert.equal(B.carriedOver({ lines: LINES, account: 'Sim101', today: '2026-11-23' }), null, 'nothing before the first day on file');
});

test('repeatCount and previousSame: a repeat line, and the last earlier time it happened with what that trade closed at', () => {
  const line = LINES.find((l) => l.code === 'size_cap' && /That is 6 in/.test(l.text));
  assert.equal(B.repeatCount(line.text), 6);
  assert.equal(B.repeatCount('Size 3 on MNQ 12-26. Your max size is 2.'), null);
  const prev = B.previousSame({ lines: LINES, trades: TRADES, line });
  assert.deepStrictEqual(prev, { trade_id: 'MNQ 12-26@2026-11-25T12:48:35.160Z', at: '2026-11-25T12:48:49.580692+00:00', pnl: 920 });
  // The earlier one with no closed trade on file is skipped, never guessed.
  assert.equal(B.previousSame({ lines: LINES, trades: [], line }), null);
});

test('costliest: the broken rule whose closed trades lost the most today (net), each trade counted once per rule', () => {
  assert.deepStrictEqual(B.costliest({ lines: LINES, trades: TRADES, account: 'Sim101', day: '2026-11-24' }), { code: 'trade_count', label: 'more trades than your limit', pnl: -410, trades: 2 });
  assert.deepStrictEqual(B.costliest({ lines: LINES, trades: TRADES, account: 'Sim101', day: '2026-11-25' }), { code: 'trade_stop', label: 'going past your per-trade stop', pnl: -192, trades: 2 }, 'net: a winning trade on the same rule counts against the losing one');
  assert.equal(B.costliest({ lines: LINES, trades: [], account: 'Sim101', day: '2026-11-25' }), null, 'no closed trades known: nothing to cost');
});

test('dayOver: the day stop reached, the day banked, or 16:45 New York (15 minutes before the close); else not yet', () => {
  const L = (code, level, account = 'Sim101') => ({ account, day: '2026-11-25', trade_id: 'day:2026-11-25', code, level, text: 'x', at: '2026-11-25T14:00:00Z' });
  const at = (iso) => Date.parse(iso);
  // 25 Nov is winter time: New York = UTC-5, so 16:45 New York = 21:45 UTC.
  assert.equal(B.dayOver({ lines: [], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T21:44:00Z') }), null);
  assert.equal(B.dayOver({ lines: [], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T21:45:00Z') }), 'close');
  assert.equal(B.dayOver({ lines: [], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T22:59:00Z') }), 'close', 'until the next day opens at 18:00 New York');
  assert.equal(B.dayOver({ lines: [], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T23:01:00Z') }), null);
  assert.equal(B.dayOver({ lines: [L('day_stop', 'near')], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T15:00:00Z') }), null, 'close to the day stop is not the end');
  assert.equal(B.dayOver({ lines: [L('day_stop', 'hit')], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T15:00:00Z') }), 'day_stop');
  assert.equal(B.dayOver({ lines: [L('banked', 'hit')], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T15:00:00Z') }), 'banked');
  assert.equal(B.dayOver({ lines: [L('day_stop', 'hit', 'APEX-2')], account: 'Sim101', day: '2026-11-25', nowMs: at('2026-11-25T15:00:00Z') }), null, 'another account\'s day stop');
  // Summer time: New York = UTC-4, so 16:45 New York = 20:45 UTC.
  assert.equal(B.dayOver({ lines: [], account: 'Sim101', day: '2026-07-15', nowMs: at('2026-07-15T20:46:00Z') }), 'close');
});
