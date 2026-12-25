'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { build, fingerprint, problemsFor, room, cleanDetail, PROBLEMS } = require('../card-report.js');

// A healthy evaluation card: linked, firm rules, a rulebook, a ledger row, traded yesterday, well above its floor.
const card = (over) => Object.assign({
  id: 's3', name: 'Tradify03', firm: 'Tradeify', size: '50K', stage: 'EVAL', active: true, brokerLinked: true, firmRules: true,
  rulesSet: 7, ledgerRow: true, balance: 51200, floor: 48000, target: 53000, start: 50000, buffer: 2000, lastTradeDay: '2026-11-19', tradedDays: 8,
}, over);
const O = { today: '2026-11-20', platformConnected: true, market: 'futures', platformName: 'NinjaTrader 8' };
const codes = (over, o) => problemsFor(card(over), Object.assign({}, O, o));

test('a healthy card has no problems', () => {
  assert.deepEqual(codes(), []);
});

test('each problem is found from the card alone', () => {
  assert.deepEqual(codes({ brokerLinked: false }), ['no_broker']);
  assert.deepEqual(codes({}, { platformConnected: false }), ['platform_down']);
  assert.deepEqual(codes({ balance: 47990 }), ['at_floor']);
  assert.deepEqual(codes({ balance: 48300 }), ['near_floor']);
  assert.deepEqual(codes({ balance: 53010 }), ['target_reached']);
  assert.deepEqual(codes({ firmRules: false }), ['no_firm_rules']);
  assert.deepEqual(codes({ rulesSet: 0 }), ['no_rulebook']);
  assert.deepEqual(codes({ ledgerRow: false }), ['no_ledger_row']);
  assert.deepEqual(codes({ lastTradeDay: '2026-11-01' }), ['idle']);
  assert.deepEqual(codes({ lastTradeDay: null }), ['never_traded']);
});

test('the platform being down is only a problem on the card being traded', () => {
  assert.deepEqual(codes({ active: false }, { platformConnected: false }), []);
  assert.deepEqual(codes({}, { platformConnected: null }), [], 'unknown is not down');
});

test('problems come most serious first', () => {
  assert.deepEqual(codes({ rulesSet: 0, ledgerRow: false, brokerLinked: false }), ['no_broker', 'no_rulebook', 'no_ledger_row']);
});

test('a closed card has nothing left to fix', () => {
  assert.deepEqual(codes({ stage: 'BREACHED', brokerLinked: false, rulesSet: 0 }), []);
  assert.deepEqual(codes({ retired: true, balance: 100 }), []);
});

test('a paper card is not judged against a firm floor, target, firm rules or the ledger', () => {
  assert.deepEqual(codes({ practice: true, balance: 95000, firmRules: false, ledgerRow: false }), []);
  assert.deepEqual(codes({ practice: true, rulesSet: 0 }), ['no_rulebook']);
});

test('room to the floor is a word, never a number', () => {
  assert.equal(room(card()), 'ok');
  assert.equal(room(card({ balance: 48400 })), 'near');
  assert.equal(room(card({ balance: 48000 })), 'at_floor');
  assert.equal(room(card({ balance: null })), 'unknown');
});

test('THE REPORT CARRIES NO MONEY, NO TRADES AND NO ACCOUNT NUMBER', () => {
  const r = build(Object.assign({}, O, { at: '2026-11-20T10:00:00Z', cards: [card({ brokerAccount: 'TDFYG50102026638', pnl: -1324.1, trades: [{ pnl: 5 }] })] }));
  const text = JSON.stringify(r);
  for (const leak of ['51200', '48000', '53000', '50000', '2000', 'TDFYG50102026638', '1324', 'pnl', 'balance', 'floor"', 'target"', 'trades"']) {
    assert.ok(!text.includes(leak), 'the report must not contain ' + leak);
  }
  assert.deepEqual(Object.keys(r.cards[0]).sort(), ['active', 'failures', 'firm', 'firm_rules', 'id', 'last_trade', 'linked', 'name', 'practice', 'problems', 'room', 'rules_set', 'size', 'stage', 'traded_days']);
});

test('the report counts the cards that need action and names the worst severity', () => {
  const r = build(Object.assign({}, O, { cards: [card(), card({ id: 's1', balance: 47000 }), card({ id: 's5', rulesSet: 0 })] }));
  assert.deepEqual([r.need_action, r.worst, r.cards.length, r.market, r.platform.connected], [1, 3, 3, 'futures', true]);
});

test('the fingerprint ignores the time and changes when a problem appears', () => {
  const a = build(Object.assign({}, O, { at: '2026-11-20T10:00:00Z', cards: [card()] }));
  const b = build(Object.assign({}, O, { at: '2026-11-20T10:05:00Z', cards: [card()] }));
  const c = build(Object.assign({}, O, { at: '2026-11-20T10:05:00Z', cards: [card({ rulesSet: 0 })] }));
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(c));
});

test('every problem has a severity, words for the admin, and a fix', () => {
  for (const [code, p] of Object.entries(PROBLEMS)) {
    assert.ok([1, 2, 3].includes(p[0]), code);
    assert.ok(p[1].length > 20 && p[2].length > 20, code);
  }
});

test('nonsense in is an empty report out, never a throw', () => {
  const r = build(null);
  assert.deepEqual([r.cards.length, r.need_action, r.worst], [0, 0, 0]);
});

test('a card action that failed is reported on its card, with the error, the newest first', () => {
  const r = build(Object.assign({}, O, { at: '2026-11-21T10:00:00Z', cards: [card(), card({ id: 's1' })], failures: [
    { cardId: 's3', action: 'account-link', detail: "Couldn't read NinjaTrader: timeout", at: '2026-11-21T09:00:00Z' },
    { cardId: 's3', action: 'eval-breach', detail: 'exception: ENOSPC', at: '2026-11-21T09:30:00Z' },
    { cardId: 's3', action: 'account-switch', detail: 'old', at: '2026-11-19T09:00:00Z' },
  ] }));
  const s3 = r.cards.find((c) => c.id === 's3');
  assert.deepEqual(s3.problems, ['action_failed']);
  assert.deepEqual(s3.failures.map((f) => f.action), ['eval-breach', 'account-link'], 'a failure older than a day has dropped off');
  assert.equal(s3.failures[1].detail, "Couldn't read NinjaTrader: timeout");
  assert.deepEqual(r.cards.find((c) => c.id === 's1').failures, []);
  assert.deepEqual([r.need_action, r.worst], [1, 3]);
});

test('a breached card still reports a failure: the breach itself may be what failed', () => {
  const r = build(Object.assign({}, O, { at: '2026-11-21T10:00:00Z', cards: [card({ stage: 'BREACHED' })], failures: [{ cardId: 's3', action: 'eval-breach', detail: 'x', at: '2026-11-21T09:59:00Z' }] }));
  assert.deepEqual(r.cards[0].problems, ['action_failed']);
});

test('the error text never carries an account number or a balance', () => {
  assert.equal(cleanDetail('That account TDFYG50102026638 is already linked'), 'That account TDFYG# is already linked');
  assert.equal(cleanDetail('balance 48,058.78 below 48000'), 'balance # below #');
  assert.equal(cleanDetail('HTTP 503 after 2 tries'), 'HTTP 503 after 2 tries');
  assert.equal(cleanDetail('x'.repeat(500)).length, 240);
});

test('a new failure changes the fingerprint, so it is sent at once', () => {
  const base = Object.assign({}, O, { at: '2026-11-21T10:00:00Z', cards: [card()] });
  assert.notEqual(fingerprint(build(base)), fingerprint(build(Object.assign({}, base, { failures: [{ cardId: 's3', action: 'account-switch', detail: 'x', at: '2026-11-21T09:59:00Z' }] }))));
});

test('the desk sends the report, and every card action that can fail reports its failure', () => {
  const fs = require('fs'); const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(CLOUD_DESK\) \{ setTimeout\(sendCardReport, 90 \* 1000\)\.unref\(\); setInterval\(sendCardReport, 5 \* 60 \* 1000\)\.unref\(\); \}/);
  assert.match(src, /failures: cardFailures/);
  for (const action of ["'account-switch'", "'account-link'", "'csv-import'", 'action, result.reason', "case 'card-failure'"]) assert.ok(src.includes(action), action);
  const page = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  for (const a of ["_cardFailed(row, 'eval-cleared')", "_cardFailed(row, 'funded-payout')", "_cardFailed(row, evalStage ? 'eval-breach' : 'funded-breach')"]) assert.ok(page.includes(a), a);
  const adapter = fs.readFileSync(path.join(__dirname, '..', 'nt8-tool-adapter.js'), 'utf8');
  assert.match(adapter, /reportCards: \(r\) => call\('POST', '\/card-report', r\)/);
});
