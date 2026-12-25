'use strict';
// Phase F (2026-11-26): the closed-trades feed. The harness's `trades` rows (read by the bridge through desk_trades) give
// the desk one chat line per closed trade of the opened account, next to the harness's own closing lines. While the feed
// flows, the desk's own "Trade closed" line (built from its own record) is quiet, so a close is said once.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../harness-trades');

// Shapes as PostgREST returns them: numbers as text, timestamps with an offset, currency null on futures.
const R = (over = {}) => ({ account: 'Sim101', day: '2026-11-25', trade_id: 'MNQ 12-26@2026-11-25T18:08:54.115Z', key: 'MNQ 12-26', side: 'Short',
  opened_at: '2026-11-25T18:08:54.115+00:00', closed_at: '2026-11-25T18:35:43.675+00:00', max_qty: '1', adds: 0, pnl: '-354.5', pnl_basis: 'realized_delta', currency: null, ...over });
const NOW = Date.parse('2026-11-25T19:00:00Z');

test('the line: money, side, size, instrument, how long it was held', () => {
  assert.equal(T.textFor(R()), 'Closed -$355 · Short 1 MNQ 12-26 · held 26 min');
  assert.equal(T.textFor(R({ pnl: '920', max_qty: '130', side: 'Long', opened_at: '2026-11-25T12:48:35.16+00:00', closed_at: '2026-11-25T12:48:50.837+00:00' })), 'Closed +$920 · Long 130 MNQ 12-26 · held 15 s');
  assert.equal(T.textFor(R({ pnl: '0.49999999999272404' })), 'Closed +$0.50 · Short 1 MNQ 12-26 · held 26 min', 'under a dollar keeps its cents, never "$0"');
  assert.equal(T.textFor(R({ adds: 2 })), 'Closed -$355 · Short 1 MNQ 12-26 · added 2 times · held 26 min');
  assert.equal(T.textFor(R({ pnl: null })), 'Closed · P&L not known yet · Short 1 MNQ 12-26 · held 26 min');
  assert.equal(T.textFor(R({ pnl_basis: 'missed_fills' })), 'Closed -$355 · Short 1 MNQ 12-26 · held 26 min · recorded while the add-on was off');
  assert.equal(T.textFor(R({ opened_at: '2026-11-25T16:00:00Z', closed_at: '2026-11-25T17:35:00Z' })), 'Closed -$355 · Short 1 MNQ 12-26 · held 1 h 35 min');
  assert.equal(T.textFor(R({ opened_at: null })), 'Closed -$355 · Short 1 MNQ 12-26');
});

test('forex keeps its cents and its own currency; the instrument and lots read as MetaTrader 5 sends them', () => {
  const fx = R({ account: '53089657@ICMarketsSC-Demo', key: 'XAUUSD', max_qty: '0.5', pnl: '-51.37', currency: 'USD' });
  assert.equal(T.textFor(fx, { forex: true }), 'Closed -$51.37 · Short 0.5 XAUUSD · held 26 min');
  assert.equal(T.textFor({ ...fx, currency: 'EUR', pnl: '12.5' }, { forex: true }), 'Closed +€12.50 · Short 0.5 XAUUSD · held 26 min');
  assert.equal(T.textFor({ ...fx, currency: 'CHF', pnl: '12.5' }, { forex: true }), 'Closed +CHF 12.50 · Short 0.5 XAUUSD · held 26 min');
  assert.equal(T.textFor(R({ pnl: '-354.5' }), { forex: true }), 'Closed -$354.50 · Short 1 MNQ 12-26 · held 26 min');
});

test('the card: a stable id per account and trade, the closing time, a calm tone', () => {
  const c = T.cardFor(R());
  assert.deepStrictEqual([c.id, c.title, c.tone, c.at, c.day, c.account], ['ht-Sim101|MNQ 12-26@2026-11-25T18:08:54.115Z', '📕 Closed -$355 · Short 1 MNQ 12-26 · held 26 min', 'info', '2026-11-25T18:35:43.675+00:00', '2026-11-25', 'Sim101']);
});

test('fold: only the opened account, each close said once, a corrected P&L replaces its own card, a restart says nothing again', () => {
  const rows = [R(), R({ trade_id: 'MNQ 12-26@2026-11-25T18:07:28.601Z', opened_at: '2026-11-25T18:07:28.601+00:00', closed_at: '2026-11-25T18:07:56.135+00:00', pnl: '9.5', side: 'Long' }), R({ account: 'APEX-2', trade_id: 'x' })];
  let r = T.fold(null, rows, 'Sim101', NOW);
  assert.deepStrictEqual(r.show.map((c) => c.title), ['📕 Closed +$10 · Long 1 MNQ 12-26 · held 27 s', '📕 Closed -$355 · Short 1 MNQ 12-26 · held 26 min'], 'oldest close first; another account is not this desk\'s feed');
  r = T.fold(JSON.parse(JSON.stringify(r.seen)), rows, 'Sim101', NOW);
  assert.deepStrictEqual(r.show, [], 'nothing new');
  r = T.fold(r.seen, [R({ pnl: '-360' })], 'Sim101', NOW);
  assert.deepStrictEqual(r.show.map((c) => [c.id, c.title]), [['ht-Sim101|MNQ 12-26@2026-11-25T18:08:54.115Z', '📕 Closed -$360 · Short 1 MNQ 12-26 · held 26 min']], 'the same card, new words');
  assert.deepStrictEqual(T.fold(r.seen, [null, { trade_id: 'x' }, R({ closed_at: null })], 'Sim101', NOW).show, [], 'open or malformed rows are skipped');
});

test('today: the closes of the current trading day, oldest first, for a page that opens later', () => {
  const rows = [R(), R({ trade_id: 'y', day: '2026-11-24', closed_at: '2026-11-24T15:00:00Z' })];
  assert.deepStrictEqual(T.today(rows, 'Sim101', '2026-11-25').map((c) => c.id), ['ht-Sim101|MNQ 12-26@2026-11-25T18:08:54.115Z']);
  assert.deepStrictEqual(T.today(null, 'Sim101', '2026-11-25'), []);
});

test('uncovered: each close the desk saw is matched to one harness close of the account within 90 s; the rest are the desk\'s to say', () => {
  const at = Date.parse('2026-11-25T18:35:50Z'); // the desk notices a close a few seconds after it happened
  const rows = [R(), R({ trade_id: 'z', closed_at: '2026-11-25T18:35:45+00:00' }), R({ account: 'APEX-2', trade_id: 'a', closed_at: '2026-11-25T18:35:44+00:00' })];
  let r = T.uncovered([{ size: 1, pnl: -354.5 }], at, rows, 'Sim101', []);
  assert.deepStrictEqual([r.left, r.used], [[], ['ht-Sim101|MNQ 12-26@2026-11-25T18:08:54.115Z']], 'the harness said it: the desk stays quiet');
  r = T.uncovered([{ size: 1, pnl: 1 }, { size: 2, pnl: 2 }, { size: 3, pnl: 3 }], at, rows, 'Sim101', r.used);
  assert.deepStrictEqual(r.left.map((t) => t.size), [2, 3], 'one harness close left for three desk closes: the desk says the other two');
  assert.deepStrictEqual(T.uncovered([{ size: 1 }], at + 10 * 60000, rows, 'Sim101', []).left.length, 1, 'a harness close ten minutes away is another trade');
  assert.deepStrictEqual(T.uncovered([{ size: 1 }], at, null, 'Sim101', []).left.length, 1, 'no harness rows: the desk says it');
});

test('wiring: bridge GET /trades -> adapter -> server pull every 5 s (silent first read) -> page; the desk\'s own close line waits for the harness\'s', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
  const adapter = read('nt8-tool-adapter.js');
  assert.match(adapter, /trades: \(\) => call\('GET', '\/trades'\), \/\/ cloud bridge only/);
  assert.match(adapter, /bridge\.harnessTrades = async \(\) => \{ try \{ const r = await api\.trades\(\); return r && r\.ok === true && Array\.isArray\(r\.trades\) \? r\.trades : null; \} catch \(_\) \{ return null; \} \};/);
  const server = read('server.js');
  assert.match(server, /async function pullHarnessTrades\(\) \{\n  if \(!CLOUD_DESK \|\| typeof mcpBridge\.harnessTrades !== 'function'\) return;/);
  assert.match(server, /if \(!Array\.isArray\(rows\)\) \{ if \(\+\+harnessTradesMiss >= 3\) harnessTradesOn = false; return; \}/, 'no feed (before the migration, or the bridge down for 15 s): the desk says its own closes');
  assert.match(server, /if \(seed\) return;\n  for \(const card of r\.show\) broadcast\(\{ type: 'harness-trade', card \}\);/);
  assert.match(server, /for \(const card of harnessTrades\.today\(harnessTradesRows, deskAccount\(\), require\('\.\/core\/day-rollup'\)\.tradingDayKey\(Date\.now\(\)\), harnessTradesOpts\(\)\)\) send\(ws, \{ type: 'harness-trade', card, replay: true \}\);/);
  assert.match(server, /setTimeout\(\(\) => \{\n    const r = harnessTrades\.uncovered\(msg\.trades, msg\.at, harnessTradesRows, deskAccount\(\), harnessClosesUsed\);/);
  assert.match(server, /closeLineOrWait\(\{\n        type: 'trade-closed-live',/, 'the desk\'s own close goes through the wait');
  const ws = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js');
  assert.match(ws, /case 'harness-trade': if \(m\.card && m\.card\.id && m\.card\.title\) thread\(\{ id: m\.card\.id, title: m\.card\.title, tone: 'info', at: Date\.parse\(m\.card\.at\) \|\| undefined \}\); break;/);
  assert.match(ws, /case 'trade-closed-live': if \(Array\.isArray\(m\.trades\) && !m\.wait\) m\.trades\.forEach/, 'a held close draws no line; the page still refreshes');
});
