'use strict';
// One account, one set of numbers (Anoop, 2026-11-24, habib22's Sim101).
//
// The cloud desk said "Practice · Sim101 · 50K", floor 48,456, target 53,000; the web app said LucidFlex 100K for
// the same account, because the desk card and My rules were two separate records and every sim got a 50K card.
// On a cloud desk the active card now takes its start, drawdown and target from the account's row in My rules
// (desk_rules), and a new practice card takes its size from the sim's balance.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState, serverTerms } = require('../pp-state');
const ns = require('../nt-sync');

// trader_accounts for habib22 / Sim101 as desk_rules returns it (production, 24 Nov).
const ROW = { account: 'Sim101', firm: 'Lucid Trading · LucidFlex 100K Evaluation (40% consistency)', start_balance: '100000', max_drawdown: '3000', drawdown_type: 'eod_trailing', daily_stop: null, profit_target: '6000' };

// 2026-11-24 (one floor): a practice card now carries no floor or target, so the terms are checked on an eval card;
// a practice card has its own test below.
function desk(serverCard, { stage = 'eval', ledger } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-card-'));
  const dir = path.join(d, 'accounts', 'ntm101');
  fs.mkdirSync(dir, { recursive: true });
  if (ledger) fs.writeFileSync(path.join(dir, 'balance_ledger.json'), JSON.stringify(ledger));
  const cfg = { acctSlots: [{ id: 'ntm101', name: 'Practice · Sim101', size: '50k', stage, brokerAccount: 'Sim101' }, { id: 'nt2', name: 'Other', size: '50k', stage: 'eval' }], activeSlotId: 'ntm101', mode: 'eval' };
  return buildPpState(d, cfg, { brokerBalance: 96227, serverCard, rules: {}, mode: 'eval' });
}

test('with no row from the server the card is exactly as before (a 50K)', () => {
  const a = desk(null).accounts[0];
  assert.deepEqual([a.size, a.start, a.floor, a.target], ['50K', 50000, 48000, 53000]);
});

test("the active card takes its size, start, floor and target from the account's row in My rules", () => {
  const st = desk(ROW);
  const a = st.accounts[0];
  assert.deepEqual([a.size, a.start, a.floor, a.target, a.balance], ['100K', 100000, 97000, 106000, 96227]);
  assert.deepEqual(st.terms['100K'], { target: 106000, start: 100000, dayCap: st.terms['100K'].dayCap }); // what the left panel reads
  assert.equal(st.accounts[1].size, '50K', 'another card is untouched');
  assert.equal(st.accounts[1].floor, 48000);
});

test('the floor still trails end of day and locks at start + 100, on the row\'s numbers', () => {
  assert.equal(desk(ROW, { ledger: { '2026-11-09': { net: 456 } } }).accounts[0].floor, 97456);
  assert.equal(desk(ROW, { ledger: { '2026-11-09': { net: 5000 } } }).accounts[0].floor, 100100);
});

test("a practice card follows the row's size but shows no floor and no target", () => {
  const a = desk(ROW, { stage: 'practice' }).accounts[0];
  assert.deepEqual([a.size, a.start, a.floor, a.target, a.stage], ['100K', 100000, null, null, 'PRACTICE']);
});

test('a funded card keeps its own payout math', () => {
  const a = desk(ROW, { stage: 'funded' }).accounts[0];
  assert.deepEqual([a.size, a.start, a.floor], ['50K', 50000, 48000]);
});

test('serverTerms: only a usable end-of-day trailing row counts', () => {
  assert.deepEqual(serverTerms(ROW), { start: 100000, buffer: 3000, target: 6000 });
  assert.deepEqual(serverTerms({ start_balance: 25000, max_drawdown: 1000 }), { start: 25000, buffer: 1000 }); // no target saved: the card keeps its own
  for (const bad of [null, undefined, {}, { start_balance: 100000 }, { start_balance: 0, max_drawdown: 3000 }, { start_balance: 3000, max_drawdown: 3000 },
    { ...ROW, drawdown_type: 'static' }, { ...ROW, drawdown_type: 'intraday_trailing' }]) assert.equal(serverTerms(bad), null, JSON.stringify(bad));
});

test('a start that is not a whole thousand keeps the card\'s own size label', () => {
  assert.equal(desk({ ...ROW, start_balance: 103988 }).accounts[0].size, '50K');
});

test('server.js hands the row to every state built with the broker balance, on a cloud desk only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /function ppServerCard\(\) \{\r?\n  if \(!CLOUD_DESK\) return null;/);
  const builds = src.split(/\n/).filter((l) => l.includes('brokerBalance: ppDisplayBrokerBalance()'));
  assert.equal(builds.length, 5);
  for (const l of builds) assert.ok(l.includes('serverCard: ppServerCard()'), l.trim().slice(0, 120));
});

test('a new practice card takes its size from the sim\'s balance; an unreadable one stays 50k', () => {
  const sim = (net) => ns.proposeCards({ ntAccounts: [{ name: 'Sim101', connection: 'Connected', net_liquidation: net }], slots: [], products: [] })[0];
  assert.equal(sim(96227).size, '100k');
  assert.equal(sim(50100).size, '50k');
  assert.equal(sim(75000).size, '50k');
  const linked = ns.proposeCards({ ntAccounts: [{ name: 'Sim101', connection: 'Connected', net_liquidation: 96227 }], slots: [{ id: 's4', name: 'paper', size: '50k', stage: 'eval' }], products: [] })[0];
  assert.equal(linked.size, '50k', 'an existing paper card keeps the size the trader gave it');
});
