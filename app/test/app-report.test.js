'use strict';
// 2026-11-06 "customer zero": the desktop app reports its own lifecycle to the admin
// timeline. Events only, never trade data; off unless the config holds a ppa_ token.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReporter, sanitize, WARNING_KINDS } = require('../app-report');

const TOKEN = 'ppa_' + 'a'.repeat(64);
function rig(cfg, replies) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-report-'));
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    const r = (replies && replies.shift()) || { status: 200, json: { accepted: 1, dropped: 0 } };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.json || {} };
  };
  const rep = createReporter({ dataDir: dir, getConfig: () => cfg, version: '3.4.1', fetchImpl, log: () => {} });
  return { rep, calls, dir };
}

test('off without a token: nothing queued, nothing sent', async () => {
  const { rep, calls, dir } = rig({});
  assert.equal(rep.enabled(), false);
  rep.report('app_seen');
  await rep.flush();
  assert.equal(calls.length, 0);
  assert.ok(!fs.existsSync(path.join(dir, 'app-report-queue.json')));
});

test('a malformed token counts as off', () => {
  assert.equal(rig({ appReportToken: 'ppa_short' }).rep.enabled(), false);
});

test('events are sent with the token, the version and the default address', async () => {
  const { rep, calls } = rig({ appReportToken: TOKEN });
  rep.report('app_started', { version: '3.4.1' });
  await rep.flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://fwmraeirutptwkibeurs.supabase.co/functions/v1/app-report');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(calls[0].body.version, '3.4.1');
  assert.equal(calls[0].body.events[0].event, 'app_started');
  assert.ok(Date.parse(calls[0].body.events[0].at) > 0);
});

test('only allowed fields leave the PC: no P&L, accounts or free text', () => {
  assert.deepEqual(sanitize({ date: '2026-11-05', plan: 'PASS', pnl: -82.7, account: 'TEST-ACCT-0001', note: 'hi' }), { date: '2026-11-05', plan: 'PASS' });
  assert.deepEqual(sanitize({ kind: 'oversize', size: 7 }), { kind: 'oversize' });
  assert.deepEqual(sanitize({ code: 'uncaughtException', message: 'secret path C:\\x' }), { code: 'uncaughtException' });
  assert.deepEqual(sanitize({ plan: 'MAYBE', date: 'yesterday', kind: 'Has Spaces' }), {});
});

test('unknown events are never queued', async () => {
  const { rep, calls } = rig({ appReportToken: TOKEN });
  rep.report('trade', { pnl: 5 });
  await rep.flush();
  assert.equal(calls.length, 0);
});

test('the queue survives a failed send and goes out next time', async () => {
  const { rep, calls, dir } = rig({ appReportToken: TOKEN }, [{ status: 503 }, { status: 200, json: { accepted: 1 } }]);
  rep.report('crash', { code: 'x' });
  await rep.flush();
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'app-report-queue.json'), 'utf8')).length, 1, 'kept on disk');
  const again = createReporter({ dataDir: dir, getConfig: () => ({ appReportToken: TOKEN }), version: '3.4.1', fetchImpl: async (u, o) => { calls.push({ body: JSON.parse(o.body) }); return { status: 200, ok: true, json: async () => ({}) }; }, log: () => {} });
  await again.flush();
  assert.equal(calls[calls.length - 1].body.events[0].event, 'crash');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'app-report-queue.json'), 'utf8')).length, 0);
});

test('a refused token stops reporting until restart, and keeps nothing', async () => {
  const { rep, calls } = rig({ appReportToken: TOKEN }, [{ status: 401 }]);
  rep.report('app_seen');
  await rep.flush();
  rep.report('app_seen');
  await rep.flush();
  assert.equal(calls.length, 1);
  assert.equal(rep.enabled(), false);
});

test('a batch is at most 50 events and the queue at most 200', async () => {
  const { rep, calls } = rig({ appReportToken: TOKEN });
  for (let i = 0; i < 260; i++) rep.report('warning', { kind: 'oversize' });
  assert.equal(rep.pending(), 200);
  await rep.flush();
  assert.equal(calls[0].body.events.length, 50);
});

test('app_seen is queued once per IST day from the PC side too', () => {
  const { rep } = rig({ appReportToken: TOKEN });
  rep.seenToday(Date.parse('2026-11-06T04:00:00Z'));
  rep.seenToday(Date.parse('2026-11-06T10:00:00Z'));
  rep.seenToday(Date.parse('2026-11-06T19:00:00Z'));   // 00:30 IST on the 7th
  assert.equal(rep.pending(), 2);
});

test('the warning map turns screen alerts into fixed kinds', () => {
  assert.equal(WARNING_KINDS['oversize-guard'], 'oversize');
  assert.equal(WARNING_KINDS['position-protection'], 'trade_stop');
  assert.equal(WARNING_KINDS['brains-warning'], undefined, 'AI credit notices are not trader warnings');
  assert.equal(WARNING_KINDS['session-alert'], undefined, 'price alerts are not rule warnings');
});

// ── Wiring in server.js ──
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the server starts the reporter and reports through broadcast, the bridge check, crashes and the day close', () => {
  assert.match(server, /const appReport = require\('\.\/app-report'\)/);
  assert.match(server, /appReporter\.start\(\)/);
  assert.match(server, /function broadcast\(obj\) \{\r?\n  wss\.clients\.forEach\(ws => send\(ws, obj\)\);\r?\n  try \{ appReporter\.warning\(obj\); \} catch \(e\) \{\}\r?\n\}/);
  assert.match(server, /appReporter\.report\(p \? 'bridge_lost' : 'bridge_connected'/);
  assert.match(server, /appReporter\.report\('crash', \{ code: String\(kind/);
  assert.match(server, /appReporter\.report\('day_closed', \{ date: d\.date, plan: rec\.review && rec\.review\.plan \}\)/);
});
