'use strict';
// R8 (2026-11-24, habib22 futures desk): the desk's Today panel said +$232 over 6 trades while Sim101 was -$263 over 8.
// Two fixes: (1) on a cloud desk the panel shows the server's day (server-day.js); (2) the desk's own record no longer
// locks itself when Sync with NinjaTrader fills a trade (core/csv-lock.js).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SD = require('../server-day');
const dayRollup = require('../core/day-rollup');

// The 8 Sim101 trades of 24 Nov (trades table, UTC), as the desk's record holds them.
const T = (o, c, size, pnl) => ({ t: Date.parse('2026-11-24T' + o + 'Z'), x: Date.parse('2026-11-24T' + c + 'Z'), size, pnl });
const DAY = [T('06:33:04', '06:33:22', 1, 10.5), T('06:44:15', '06:49:08', 19, 153), T('06:49:12', '06:49:39', 12, 50), T('06:49:39', '06:49:51', 11, 89),
  T('11:52:04', '11:52:33', 3, 81.5), T('11:54:11', '12:00:45', 3, -93.5), T('12:15:03', '12:18:19', 16, -346.5), T('12:24:42', '12:25:14', 10, -207)];

test('pick: the server row for the account being read, for today or later; nothing else', () => {
  const rows = [{ account: 'Sim101', day: '2026-11-24', pnl: -263, trades: 8 }, { account: 'APEX-1', day: '2026-11-24', pnl: 40, trades: 1 }];
  assert.deepStrictEqual(SD.pick(rows, 'Sim101', '2026-11-24'), { account: 'Sim101', day: '2026-11-24', pnl: -263, trades: 8 });
  assert.equal(SD.pick(rows, 'Sim101', '2026-11-25'), null, "yesterday's row is not today's day");
  assert.equal(SD.pick(rows, 'Sim101', '2026-11-23').day, '2026-11-24', 'the server decides the day');
  assert.equal(SD.pick(rows, 'Other', '2026-11-24'), null);
  assert.equal(SD.pick([{ account: 'Sim101', day: '2026-11-24', pnl: null }], 'Sim101', '2026-11-24'), null, 'no number, no override');
  assert.equal(SD.pick(null, 'Sim101', '2026-11-24'), null);
});

test('applyToToday: the server number wins; the desk count stays when the server sent none', () => {
  const frozen = { pnl: 232, peak: 290.5, trough: 0, n: 6 };
  assert.deepStrictEqual(SD.applyToToday(frozen, { day: '2026-11-24', pnl: -263, trades: 8 }), { pnl: -263, peak: 290.5, trough: -263, n: 8, source: 'server', day: '2026-11-24' });
  assert.equal(SD.applyToToday(frozen, { day: '2026-11-24', pnl: -263, trades: null }).n, 6);
  assert.strictEqual(SD.applyToToday(frozen, null), frozen);
});

test('replay of 24 Nov: the frozen desk record (+$232, 6 trades) and the server day give Today -$263 over 8, red', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-r8-'));
  const slot = path.join(dir, 'accounts', 's1'); fs.mkdirSync(slot, { recursive: true });
  const today = dayRollup.tradingDayKey(Date.now());
  // The desk's record as it stood live: six rows, +$232 (the rollup with fees), then nothing more.
  fs.writeFileSync(path.join(slot, 'day_trades.json'), JSON.stringify({ [today]: DAY.slice(0, 6).map((r) => ({ ...r, pnlBasis: 'gross', source: 'nt-journal' })) }));
  fs.writeFileSync(path.join(slot, 'gr_history.json'), JSON.stringify([{ date: today, pnl: 232, peak: 290.5, worst: 0, n: 6 }]));
  const cfg = { acctSlots: [{ id: 's1', name: 'Sim101', brokerAccount: 'Sim101', size: '50k', stage: 'practice' }], activeSlotId: 's1', nt8Account: 'Sim101' };
  const build = (serverDay) => require('../pp-state').buildPpState(dir, cfg, { rules: { tradesPerDay: 10 }, cloud: true, serverDay });
  const before = build(null).today;
  assert.deepStrictEqual([before.pnl, before.n], [232, 6], 'what the panel showed live');
  // account_days for Sim101 on 24 Nov: pnl -263; the harness's trades that day: 8 rows summing -263.
  const sd = SD.pick([{ account: 'Sim101', day: today, pnl: -263, trades: 8, updated_at: '2026-11-24T12:33:07Z' }], 'Sim101', today);
  const st = build(sd);
  assert.deepStrictEqual([st.today.pnl, st.today.n, st.today.source], [-263, 8, 'server']);
  assert.equal(st.dayPlan.trades, 8, 'the READY strip and the trade cap count the harness\'s trades ("8 of 10")');
  // The panel colours the figure with pc(): red when negative.
  const pc = (v) => (v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--text-dim)');
  assert.equal(pc(st.today.pnl), 'var(--red)');
  const left = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v2-left.jsx'), 'utf8');
  assert.match(left, /color:empty\?'var\(--text-dim\)':pc\(today\.pnl\)/, 'the Today figure is coloured by its sign');
});

test('wiring: bridge GET /day -> adapter -> server poll -> pp-state; the page re-reads on server-day and its two live writers stand down', () => {
  const B = require('../../cloud/bridge/server.js');
  B.setMarketForTest('futures');
  assert.deepStrictEqual(B.keepDays([{ account: 'Sim101', day: '2026-11-23', pnl: '-1374', trades: 10 }, { account: 'Sim101', day: '2026-11-24', pnl: '-263', trades: 8 }, { account: '1515300855@FTMO-Demo', day: '2026-11-24', pnl: '5', trades: 1 }]),
    [{ account: 'Sim101', day: '2026-11-24', pnl: -263, trades: 8, updated_at: null }], 'newest day per account, this market only');
  const [url, opts] = B.readRequest('day', {}, { DESK_KEY: 'ppd_x', SUPABASE_URL: 'https://s', SUPABASE_ANON_KEY: 'k' });
  assert.equal(url, 'https://s/rest/v1/rpc/desk_day'); assert.deepStrictEqual(JSON.parse(opts.body), { p_key: 'ppd_x' });
  const bridge = fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'bridge', 'server.js'), 'utf8');
  assert.match(bridge, /case '\/day': return json\(res, 200, \{ days: withFloors\(serverDays, serverFloors\) \}\);/);
  assert.match(bridge, /days: singleFlight\(pollDays\)/); // since E3 (batch C) the ring scheduler runs it, with a backstop timer
  const adapter = fs.readFileSync(path.join(__dirname, '..', 'nt8-tool-adapter.js'), 'utf8');
  assert.match(adapter, /day: \(\) => call\('GET', '\/day'\)/);
  assert.match(adapter, /bridge\.serverDays = async \(\) =>/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /serverDay: CLOUD_DESK \? require\('\.\/server-day'\)\.pick\(serverDays, deskAccount\(\), dayRollup\.tradingDayKey\(Date\.now\(\)\)\) : null/);
  assert.match(server, /broadcast\(\{ type: 'server-day' \}\);/);
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  assert.match(ws, /case 'server-day': refreshState\(\); break;/);
  // Applied outside the active-card block: the first replay ran on a desk with no card yet and the panel stayed $0.
  assert.match(ws.replace(/\r\n/g, '\n'), /window\.PP_SERVER_DAY = [^\n]*\n\s*if \(s\.today\) call\(function \(u\) \{ if \(u\.setToday\) u\.setToday\(s\.today\); \}\);\n\s*window\.PP_SNAP = s;/);
  assert.match(ws, /m\.sum && typeof m\.sum === 'object' && !window\.PP_SERVER_DAY\) call/);
  assert.match(ws, /m\.dayPnlSource === 'broker' && !m\.dayPnlStale && !window\.PP_SERVER_DAY\) call/);
});
