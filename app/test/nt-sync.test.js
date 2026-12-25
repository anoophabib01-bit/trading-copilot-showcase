'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ns = require('../nt-sync');

// Made-up account numbers only.
const NT = [
  { name: 'Sim101', connection: 'Connected', net_liquidation: 99817 },
  { name: 'TDFYG50100000001', connection: 'Connected', net_liquidation: 49243 },
  { name: 'LFE02500000000009', connection: 'Connected', net_liquidation: 24960 },
  { name: 'FTDFYSLX50800000002', connection: 'Connected', net_liquidation: 49736 },
  { name: 'DEMO0000003', connection: 'NoConnection', net_liquidation: 0 },
];
const PRODUCTS = [
  { firm: 'Lucid Trading', product: 'LucidFlex 25K Evaluation (40% consistency)', packId: 'lucidflex-25k-eod-eval', accountSize: 25000 },
  { firm: 'Lucid Trading', product: 'LucidFlex 50K Evaluation (50% consistency add-on)', packId: 'lucidflex-50k-eod-eval-c50', accountSize: 50000 },
  { firm: 'Lucid Trading', product: 'LucidFlex 50K Evaluation (40% consistency)', packId: 'lucidflex-50k-eod-eval', accountSize: 50000 },
  { firm: 'Tradeify', product: 'Select Evaluation 50K', packId: 'tradeify-select-50k-eval', accountSize: 50000 },
];
const SLOTS = [
  { id: 's1', name: 'liucid 25', size: '25k', stage: 'eval', brokerAccount: 'LFE02500000000009' },
  { id: 's3', name: 'Tradify03', size: '50k', stage: 'eval', brokerAccount: 'TDFYG50100000001' },
  { id: 's4', name: 'paper', size: '50k', stage: 'eval' },
];

test('a connected account with no card gets a pre-filled card: firm, size and product from the number and balance', () => {
  const p = ns.proposeCards({ ntAccounts: NT, slots: SLOTS, products: PRODUCTS });
  const t = p.find((x) => x.account === 'FTDFYSLX50800000002');
  assert.equal(t.firm, 'Tradeify');
  assert.equal(t.size, '50k');
  assert.equal(t.packId, 'tradeify-select-50k-eval');
  assert.equal(t.stage, 'eval');
  assert.equal(t.name, 'Tradeify 50K · …0002');
  assert.ok(!p.some((x) => x.account === 'LFE02500000000009'), 'an account with a card is not proposed again');
  assert.ok(!p.some((x) => x.account === 'DEMO0000003'), 'an account that is not connected is not proposed');
});

test('Sim101 links to an unlinked paper card instead of becoming a new one, and a plain product beats an add-on', () => {
  const p = ns.proposeCards({ ntAccounts: NT, slots: SLOTS, products: PRODUCTS });
  const sim = p.find((x) => x.account === 'Sim101');
  assert.equal(sim.linkTo, 's4');
  assert.equal(sim.stage, 'practice');
  const lucid50 = ns.proposeCards({ ntAccounts: [{ name: 'LFE05000000000001', connection: 'Connected', net_liquidation: 50100 }], slots: [], products: PRODUCTS })[0];
  assert.equal(lucid50.packId, 'lucidflex-50k-eod-eval');
});

test('an account the size cannot be read from is proposed with no size, for the trader to pick', () => {
  const p = ns.proposeCards({ ntAccounts: [{ name: 'TDFYG99900000001', connection: 'Connected', net_liquidation: 73000 }], slots: [], products: PRODUCTS })[0];
  assert.equal(p.size, null);
  assert.equal(p.packId, null);
});

const fill = (acct, side, q, price, t, id) => ({ account: acct, instrument: 'MNQ 12-26', side, quantity: q, price, time_utc: t, execution_id: id });
test('fills become round trips per account: vwap prices, peak size, a reversal splits, duplicates are dropped', () => {
  const f = [
    fill('A', 'Long', 1, 100, '2026-11-04T06:00:00Z', 'e1'), fill('A', 'Long', 1, 102, '2026-11-04T06:00:10Z', 'e2'),
    fill('A', 'Long', 1, 102, '2026-11-04T06:00:10Z', 'e2'), // logged twice
    fill('A', 'Short', 2, 105, '2026-11-04T06:01:00Z', 'e3'),
    fill('A', 'Long', 1, 104, '2026-11-04T06:02:00Z', 'e4'), fill('A', 'Short', 2, 103, '2026-11-04T06:03:00Z', 'e5'), // long 1, reverse to short 1
    fill('A', 'Long', 1, 101, '2026-11-04T06:04:00Z', 'e6'),
    fill('B', 'Short', 1, 200, '2026-11-04T06:00:00Z', 'b1'),
  ];
  const trips = ns.tripsFromFills(f);
  const a = trips.filter((t) => t.account === 'A');
  assert.equal(a.length, 3);
  assert.deepEqual([a[0].side, a[0].qty, a[0].entryPrice, a[0].exitPrice], ['LONG', 2, 101, 105]);
  assert.deepEqual([a[1].side, a[1].qty, a[1].entryPrice, a[1].exitPrice], ['LONG', 1, 104, 103]);
  assert.deepEqual([a[2].side, a[2].qty, a[2].entryPrice, a[2].exitPrice], ['SHORT', 1, 103, 101]);
  assert.equal(trips.filter((t) => t.account === 'B').length, 0, 'a position still open is not a trade yet');
});

test('round trips become CSV rows the importer reads, with exact gross P&L and local times', () => {
  const trips = ns.tripsFromFills([fill('A', 'Long', 1, 28182.75, '2026-11-04T06:13:21Z', 'x1'), fill('A', 'Short', 1, 28179, '2026-11-04T06:13:55Z', 'x2')]);
  const csv = ns.tripsToCsv(trips);
  const [head, row] = csv.split('\n');
  assert.equal(head, 'symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,buyFillId,sellFillId');
  const cells = row.split(',');
  assert.equal(cells[0], 'MNQZ6');
  assert.equal(cells[4], '-7.5', '-3.75 points x $2');
  const local = new Date(Date.parse('2026-11-04T06:13:21Z'));
  assert.equal(cells[5], ns.localStamp(local.getTime()));
  assert.equal(cells[7], 'x1');
});

test('a short trade buys at its exit and sells at its entry', () => {
  const trips = ns.tripsFromFills([fill('A', 'Short', 1, 110, '2026-11-04T06:00:00Z', 's1'), fill('A', 'Long', 1, 100, '2026-11-04T06:05:00Z', 's2')]);
  const cells = ns.tripsToCsv(trips).split('\n')[1].split(',');
  assert.equal(cells[2], '100');
  assert.equal(cells[3], '110');
  assert.equal(cells[4], '20');
  assert.ok(cells[6] < cells[5], 'sold before bought');
});

test('the preview counts trades a card already has and the ones it is missing', () => {
  const trips = ns.tripsFromFills([fill('A', 'Long', 1, 100, '2026-11-04T06:00:00Z', 'p1'), fill('A', 'Short', 1, 101, '2026-11-04T06:01:00Z', 'p2'),
    fill('A', 'Long', 1, 100, '2026-11-04T07:00:00Z', 'p3'), fill('A', 'Short', 1, 99, '2026-11-04T07:02:00Z', 'p4')]);
  const have = [{ t: Date.parse('2026-11-04T06:00:01Z'), x: Date.parse('2026-11-04T06:01:00Z'), size: 1 }];
  const pv = ns.previewFor(trips, have);
  assert.equal(pv.total, 2);
  assert.equal(pv.have, 1);
  assert.equal(pv.missing, 1);
});

test('rebuilt rows go through the real CSV importer onto the right day, at the right P&L', () => {
  const csv = require('../csv-import');
  const rules = require('../rules.json');
  const trips = ns.tripsFromFills([fill('A', 'Long', 1, 28182.75, '2026-11-04T06:13:21Z', 'r1'), fill('A', 'Short', 1, 28179, '2026-11-04T06:13:55Z', 'r2')]);
  const p = csv.parseCsvTrades(ns.tripsToCsv(trips), rules, 4);
  const days = Object.keys(p.byDate);
  assert.equal(days.length, 1, 'one trading day');
  const t = p.byDate[days[0]][0];
  assert.equal(t.pnl, -7.5);
  assert.equal(t.entryMs, Date.parse('2026-11-04T06:13:21Z'));
  assert.equal(t.exitMs, Date.parse('2026-11-04T06:13:55Z'));
});

test('pressing Sync again adds only the trades a card is missing, for that account only', () => {
  const trips = ns.tripsFromFills([fill('A', 'Long', 1, 100, '2026-11-04T06:00:00Z', 'm1'), fill('A', 'Short', 1, 101, '2026-11-04T06:01:00Z', 'm2'),
    fill('A', 'Long', 2, 100, '2026-11-04T07:00:00Z', 'm3'), fill('A', 'Short', 2, 99, '2026-11-04T07:02:00Z', 'm4'),
    fill('B', 'Long', 1, 100, '2026-11-04T07:00:00Z', 'm5'), fill('B', 'Short', 1, 99, '2026-11-04T07:02:00Z', 'm6')]);
  const have = [{ t: Date.parse('2026-11-04T06:00:02Z'), x: Date.parse('2026-11-04T06:01:00Z'), size: 1 }];
  const miss = ns.missingTrips(trips, 'A', have);
  assert.equal(miss.length, 1);
  assert.equal(miss[0].qty, 2);
  const all = have.concat(miss.map((t) => ({ t: t.entryAt, x: t.exitAt, size: t.qty })));
  assert.equal(ns.missingTrips(trips, 'A', all).length, 0, 'a second Sync finds nothing to add');
});

test('days before a card started are held back, so another account history never lands on it', () => {
  const byDate = { '2026-11-02': [{ pnl: 1 }, { pnl: 2 }], '2026-11-03': [{ pnl: 3 }], '2026-11-04': [{ pnl: 4 }] };
  const s = ns.splitAtStart(byDate, '2026-11-03T00:00:00.000Z');
  assert.deepEqual(Object.keys(s.keep), ['2026-11-03', '2026-11-04']);
  assert.equal(s.before, 2);
  assert.equal(s.floor, '2026-11-03');
  assert.equal(ns.splitAtStart(byDate, null).before, 0, 'a card with no first day yet takes everything');
});

// 2026-11-19 forex: a MetaTrader 5 account (<login>@<server>) is named by its login, never by its server's last four
// letters ("…Demo"), and its firm comes from the server name (FTMO, FundingPips, The5ers).
test('a MetaTrader 5 account gets its firm from the server and its card name from the login', () => {
  const products = [{ firm: 'FTMO', product: 'FTMO Challenge 100K (2-step)', packId: 'ftmo-2step-100k', accountSize: 100000 }];
  const [p] = ns.proposeCards({ ntAccounts: [{ name: '1515300855@FTMO-Demo', connection: 'Connected', net_liquidation: 98300 }], slots: [], products });
  assert.equal(p.firm, 'FTMO');
  assert.equal(p.size, '100k');
  assert.equal(p.packId, 'ftmo-2step-100k');
  assert.match(p.name, /^FTMO 100K · …0855$/);
  assert.equal(ns.firmOf('53089657@FundingPips2-SIM'), 'FundingPips');
  assert.equal(ns.firmOf('2600123@FivePercentOnline-Demo'), 'The5ers');
  assert.equal(ns.firmOf('53089657@ICMarketsSC-Demo'), null, 'a broker, not a prop firm');
});

// 2026-11-19 Anoop: the forex desk says MetaTrader 5, never NinjaTrader, and has the Sync button too.
test('the Sync button and sheet name the desk\'s own platform, on forex as on futures', () => {
  const fs = require('node:fs'), path = require('node:path');
  const ui = fs.readFileSync(path.join(__dirname, '../renderer/design/ui_kits/payoutpartner/v3-accounts.jsx'), 'utf8');
  assert.doesNotMatch(ui, /market\(\)==='forex'\)&&window\.PPLiveAct&&window\.PPLiveAct\.ntSyncPreview/, 'the button is not hidden on forex');
  assert.match(ui, /⟳ Sync with \{window\.SizeWords\.platformName\(\)\}/);
  assert.match(ui, /Sync with \{plat\}<\/span>/);
  assert.doesNotMatch(ui, /Reading NinjaTrader…|>Sync with NinjaTrader</);
  const srv = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  assert.match(srv, /'Synced with ' \+ SW\.platformName\(\)/);
  assert.match(srv, /if \(forex && msg\.history !== false\) await fillForexHistory\(\)/);
  // The re-read notice names the desk's own platform; only the TradingView backup gets "broker panel".
  const ws = fs.readFileSync(path.join(__dirname, '../renderer/design/ui_kits/payoutpartner/Workspace live.html'), 'utf8');
  assert.match(ws, /ppFeedName\(\)!=='TradingView'\?'Re-reading your '\+window\.ppFeedName\(\)\+' account/);
  assert.doesNotMatch(ws, /'Re-reading your NinjaTrader account/, 'no hardcoded platform in the re-read notice');
});
