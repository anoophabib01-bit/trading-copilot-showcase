'use strict';
// Forex desk F5 (MT5 add-on 1.2): the chart checks (slice B) for forex, on the same plans that get them on futures
// (Anoop 2026-11-13: Elite and the 7-day trial). Pro keeps the levels-only forex list. The forex instruments are
// the futures twins (design section 8): XAUUSD = MGC, US100 = MNQ, plus EURUSD; EMA cross and ADX stay on the MNQ
// twin only, as on futures (Playbook D and C-ADX were validated on MNQ alone).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const watchJs = pathToFileURL(path.join(root, 'supabase', 'functions', '_shared', 'connector-watch.js')).href;
const tiersJs = pathToFileURL(path.join(root, 'supabase', 'functions', '_shared', 'tiers.js')).href;
const MIGRATION = path.join(root, 'supabase', 'migrations', '20261117120000_forex_watch_list_slice_b.sql');

test('forex_b is the forex list followed by the forex chart checks, and the migration says the same', async () => {
  const { FOREX_WATCH_LIST, FOREX_SLICE_B_CHECKS, FOREX_B_WATCH_LIST } = await import(watchJs);
  assert.deepEqual(FOREX_B_WATCH_LIST.checks, [...FOREX_WATCH_LIST.checks, ...FOREX_SLICE_B_CHECKS]);
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const m = sql.match(/'(\[[\s\S]*?\])'::jsonb/);
  assert.ok(m, 'chart checks JSON not found in the migration');
  assert.deepEqual(JSON.parse(m[1]), FOREX_SLICE_B_CHECKS);
  assert.match(sql, /'forex_b'/);
});

test('the forex chart checks mirror the futures ones on the twins, and pass the judge', async () => {
  const { SLICE_B_CHECKS, FOREX_SLICE_B_CHECKS, FOREX_B_WATCH_LIST, watchBlock, TEMPLATES } = await import(watchJs);
  const twin = { MNQ: 'US100', MGC: 'XAUUSD' };
  const mirrored = SLICE_B_CHECKS.map((c) => ({ ...c, id: c.id.replace(c.instrument, twin[c.instrument]), instrument: twin[c.instrument] }));
  for (const c of mirrored) assert.ok(FOREX_SLICE_B_CHECKS.some((f) => JSON.stringify(f) === JSON.stringify(c)), 'missing ' + c.id);
  const eur = FOREX_SLICE_B_CHECKS.filter((c) => c.instrument === 'EURUSD').map((c) => c.template).sort();
  assert.deepEqual(eur, ['bias', 'engulf', 'engulf', 'engulf', 'engulf', 'fvg', 'po3', 'sfp']);
  assert.ok(!FOREX_SLICE_B_CHECKS.some((c) => /MNQ|MGC/.test(c.instrument)));
  const block = watchBlock(FOREX_B_WATCH_LIST, true);
  assert.equal(block.checks.length, FOREX_B_WATCH_LIST.checks.filter((c) => !['sfp', 'adx'].includes(c.template)).length, 'only the retired sfp/adx checks are filtered out');
  for (const c of block.checks) assert.ok(TEMPLATES.has(c.template), c.id);
});

test('MetaTrader Elite and trial get forex_b; Pro gets forex; Standard and NinjaTrader are unchanged', async () => {
  const { watchListId } = await import(tiersJs);
  assert.equal(watchListId({}, { limits: { list: 'elite' } }, 'mt5'), 'forex_b');
  assert.equal(watchListId({}, { limits: { list: 'trial' } }, 'mt5'), 'forex_b');
  assert.equal(watchListId({}, { limits: { list: 'pro' } }, 'mt5'), 'forex');
  assert.equal(watchListId({}, { limits: { list: 'standard' } }, 'mt5'), 'standard');
  for (const t of ['elite', 'trial', 'pro', 'standard']) assert.equal(watchListId({}, { limits: { list: t } }, 'nt8'), t);
  assert.equal(watchListId({}, {}, 'mt5'), 'forex');
});
