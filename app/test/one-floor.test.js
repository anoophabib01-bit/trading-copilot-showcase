'use strict';
// One floor, and none for a practice card (Anoop, 2026-11-24, habib22's Sim101).
//
// The cloud desk trailed Sim101's floor from its own ledger (about 97,456) while the web app said 98,774.50 from
// every account_days close. The server now computes the floor once (rules.js accountFloor, served by desk-state
// {action:'floors'}); the bridge carries it on GET /day, server.js hands it to pp-state as serverCard.server_floor, and
// the active card shows it, with its own as the fallback. A practice card shows no floor and no target at all.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState } = require('../pp-state');
const SD = require('../server-day');
const B = require('../../cloud/bridge/server.js');

const ROW = { account: 'LFE0506-1', firm: 'Lucid Trading · LucidFlex 100K Evaluation', start_balance: '100000', max_drawdown: '3000', drawdown_type: 'eod_trailing', profit_target: '6000' };

function desk(serverCard, { stage = 'eval', ledger, broker = 'LFE0506-1' } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-floor-'));
  const dir = path.join(d, 'accounts', 'c1');
  fs.mkdirSync(dir, { recursive: true });
  if (ledger) fs.writeFileSync(path.join(dir, 'balance_ledger.json'), JSON.stringify(ledger));
  const cfg = { acctSlots: [{ id: 'c1', name: 'Card', size: '100k', stage, brokerAccount: broker }, { id: 'c2', name: 'Other', size: '50k', stage: 'eval' }], activeSlotId: 'c1', mode: 'eval' };
  return buildPpState(d, cfg, { brokerBalance: 96227, serverCard, rules: {}, mode: 'eval' });
}

test("the active card shows the server's floor instead of the one it trails from its ledger", () => {
  const ledger = { '2026-11-09': { net: 456 } };
  assert.equal(desk(ROW, { ledger }).accounts[0].floor, 97456, 'before: the desk\'s own trail');
  const st = desk({ ...ROW, server_floor: 98774.5 }, { ledger });
  assert.equal(st.accounts[0].floor, 98774.5, 'after: the web app\'s number');
  assert.equal(st.accounts[0].math.floor, 98774.5, 'the math the panel and the odds read agrees');
  assert.equal(st.accounts[0].target, 106000, 'the target still comes from the row');
  assert.equal(st.accounts[1].floor, 48000, 'another card is untouched');
});

test('no server floor (no read yet, desk-state not deployed, no drawdown saved): the desk keeps its own', () => {
  for (const sf of [undefined, null, '', 'x']) assert.equal(desk({ ...ROW, server_floor: sf }).accounts[0].floor, 97000, String(sf));
  assert.equal(desk(null).accounts[0].floor, 97000);
});

test('a funded card shows the server floor too; a row that is not end-of-day trailing still gets it', () => {
  assert.equal(desk({ ...ROW, server_floor: 101500 }, { stage: 'funded' }).accounts[0].floor, 101500);
  assert.equal(desk({ ...ROW, drawdown_type: 'intraday_trailing', server_floor: 99500 }).accounts[0].floor, 99500);
});

test('a practice card: no floor and no target, whatever the server or the ledger says', () => {
  const a = desk({ ...ROW, account: 'Sim101', server_floor: 98774.5 }, { stage: 'practice', broker: 'Sim101' }).accounts[0];
  assert.equal(a.stage, 'PRACTICE');
  assert.equal(a.floor, null);
  assert.equal(a.target, null);
  assert.equal(a.balance, 96227, 'the balance still shows');
  assert.equal(desk(null, { stage: 'practice', broker: 'Sim101' }).accounts[0].floor, null);
});

test('server-day floorFor: the account\'s floor from GET /day, whatever the row\'s day', () => {
  const rows = [{ account: 'LFE0506-1', day: '2026-11-21', pnl: 40, trades: 1, floor: '98774.5' }, { account: 'Sim101', day: null, pnl: null, floor: null }];
  assert.equal(SD.floorFor(rows, 'LFE0506-1'), 98774.5);
  assert.equal(SD.floorFor(rows, 'Sim101'), null);
  assert.equal(SD.floorFor(rows, 'Other'), null);
  assert.equal(SD.floorFor(null, 'LFE0506-1'), null);
  assert.equal(SD.pick(rows, 'Sim101', '2026-11-24'), null, 'a floor-only row is never taken for a day');
});

test('bridge: desk-state floors -> GET /day rows', () => {
  const [url, opts] = B.floorsRequest({ DESK_KEY: 'ppd_x', SUPABASE_URL: 'https://s' });
  assert.equal(url, 'https://s/functions/v1/desk-state');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.headers.Authorization, 'Bearer ppd_x');
  assert.deepEqual(JSON.parse(opts.body), { action: 'floors' });
  assert.equal(B.floorsRequest({ SUPABASE_URL: 'https://s', SUPABASE_SERVICE_KEY: 'k' }), null, 'service-key desk: no floors, its own floor');
  const m = B.keepFloors({ floors: [{ account: 'LFE0506-1', floor: 98774.5 }, { account: 'Sim101', floor: null }, { account: '', floor: 1 }, null, { account: 'X', floor: 'bad' }] });
  assert.deepEqual([...m], [['LFE0506-1', 98774.5], ['Sim101', null], ['X', null]]);
  assert.equal(B.keepFloors({ error: 'unknown action' }), null, 'an older desk-state: keep what we had');
  const days = [{ account: 'LFE0506-1', day: '2026-11-24', pnl: -263, trades: 8, updated_at: null }];
  assert.deepEqual(B.withFloors(days, m), [
    { account: 'LFE0506-1', day: '2026-11-24', pnl: -263, trades: 8, updated_at: null, floor: 98774.5 },
    { account: 'Sim101', day: null, pnl: null, trades: null, updated_at: null, floor: null },
    { account: 'X', day: null, pnl: null, trades: null, updated_at: null, floor: null },
  ]);
  assert.deepEqual(B.withFloors(days, new Map()), [{ ...days[0], floor: null }]);
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'bridge', 'server.js'), 'utf8');
  assert.match(src, /setInterval\(singleFlight\(pollFloors\), 60000\);/);
  assert.match(src, /pollDays\(\), pollFloors\(\)\]\);/);
});

test('server.js: the active card\'s row carries the server floor, and a new floor re-reads the page', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /const floor = require\('\.\/server-day'\)\.floorFor\(serverDays, name\);\n  return row && floor != null \? Object\.assign\(\{\}, row, \{ server_floor: floor \}\) : row;/);
  assert.match(src, /\+ '\|' \+ require\('\.\/server-day'\)\.floorFor\(serverDays, deskAccount\(\)\); \/\/ a new floor re-reads too/);
});

test('left panel: a practice card shows no cushion, floor, target, day cap or payout clock; the day stop stays', () => {
  const left = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v2-left.jsx'), 'utf8');
  assert.match(left, /const practice=L&&!!acct&&acct\.stage==='PRACTICE';/);
  assert.match(left, /const capped=stage!=='FUNDED'&&!practice&&terms\.dayCap!=null/);
  assert.match(left, /acct\.floor!=null\?acct\.floor:practice\?null:\(terms\.start-2000\)/);
  assert.match(left, /const belowFloor=L&&!breached&&!practice&&cushion<0;/);
  assert.match(left, /\{state==='loading'\|\|practice\?'—':fmt\(/, 'the cushion reads —');
  assert.match(left, /\{!practice&&<div style=\{\{height:4,/, 'no cushion bar');
  assert.match(left, /\{practice\?'Practice account · no firm loss limit':breached\?/);
  assert.match(left, /\{L&&PP\.clock&&!practice&&/);
  assert.match(left, /practice\?'Practice account · no firm loss limit or target':overCap\?/);
  assert.match(left, /v=\{practice\?'—':fmt\(floor\)\}/);
  assert.match(left, /<VKV k="Target" tip="[^"]+" v=\{practice\?'—':fmt\(terms\.target\)\}/);
  assert.match(left, /<VKV k="Day stop" tip="[^"]+" v=\{L\?\(P\.dayStop!=null/, 'the trader\'s own day stop is untouched');
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  assert.match(ws, /cushionToFloor: a\.floor == null \? null :/, 'End day saves no cushion for a practice card');
});
