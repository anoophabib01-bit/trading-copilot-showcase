'use strict';
// MT5 add-on 1.1 Task 5: the forex watch list. The migration's row and FOREX_WATCH_LIST (connector-watch.js) must
// be the same list, every check must be one the server and the MT5 add-on accept, and a MetaTrader Connector must
// be handed that list rather than the futures one (MNQ/MGC checks mean nothing to an MT5 terminal).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const watchJs = pathToFileURL(path.join(root, 'supabase', 'functions', '_shared', 'connector-watch.js')).href;
const tiersJs = pathToFileURL(path.join(root, 'supabase', 'functions', '_shared', 'tiers.js')).href;
const MIGRATION = path.join(root, 'supabase', 'migrations', '20261117100000_forex_watch_list.sql');

test("the migration's forex list is FOREX_WATCH_LIST, check for check", async () => {
  const { FOREX_WATCH_LIST } = await import(watchJs);
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const m = sql.match(/'(\[[\s\S]*?\])'::jsonb/);
  assert.ok(m, 'forex checks JSON not found in the migration');
  assert.deepEqual(JSON.parse(m[1]), FOREX_WATCH_LIST.checks);
  assert.match(sql, /id = 'forex'|values \('forex'/, 'the row must be the forex list');
});

test('the forex list is the three forex instruments, and every check passes the server\'s own judge', async () => {
  const { FOREX_WATCH_LIST, SLICE_A, TEMPLATES, watchBlock } = await import(watchJs);
  const block = watchBlock(FOREX_WATCH_LIST, true);
  assert.equal(block.engine, 'on');
  assert.equal(block.checks.length, FOREX_WATCH_LIST.checks.length, 'no check was filtered out as unknown');
  for (const c of block.checks) assert.ok(TEMPLATES.has(c.template), c.id);
  const levels = block.checks.filter((c) => c.template === 'levels').map((c) => c.instrument);
  assert.deepEqual(levels, ['XAUUSD', 'US100', 'EURUSD'], 'design §8: the forex twins of MGC and MNQ, plus EURUSD');
  for (const c of block.checks) assert.ok(SLICE_A.includes(c.template), c.id + ' is not in slice A (1.1 runs slice A)');
  assert.ok(!block.checks.some((c) => /MNQ|MGC/.test(c.instrument)), 'no futures instrument on a forex list');
});

test('a MetaTrader Connector is handed the forex list; NinjaTrader keeps the default', async () => {
  const { watchListId } = await import(tiersJs);
  assert.equal(watchListId({}, {}, 'mt5'), 'forex');
  assert.equal(watchListId({}, {}, 'mt4'), 'forex');
  assert.equal(watchListId({}, {}, 'nt8'), 'default');
  assert.equal(watchListId({}, {}, null), 'default', 'an add-on that says nothing is the futures one');
  // the Fleet board's own choice still wins over everything
  assert.equal(watchListId({ watch_list: 'elite' }, {}, 'mt5'), 'elite');
});

// Review finding (2026-11-17): tier_limits() sets a list for EVERY live tier, so a rule that let the plan's list win
// outright never reached 'forex' for anyone paying or on a trial - their MT5 add-on got MNQ/MGC checks and watched
// nothing. The plan's tier still decides WHAT a trader gets; the platform decides WHICH market it is for.
test('every live tier on MetaTrader gets forex checks, and Standard keeps its no-levels rule', async () => {
  const { watchListId } = await import(tiersJs);
  for (const tier of ['pro', 'elite', 'trial']) {
    // F5: Elite and the trial get forex_b (forex + the chart checks), see watch-list-forex-b.test.js
    assert.equal(watchListId({}, { limits: { list: tier } }, 'mt5'), tier === 'pro' ? 'forex' : 'forex_b', tier + ' on MT5');
    assert.equal(watchListId({}, { limits: { list: tier } }, 'nt8'), tier, tier + ' on NinjaTrader is unchanged');
  }
  // Standard is the three account checks only (Level Watch is a Pro feature); they carry no instrument, so they suit MT5 as they are
  assert.equal(watchListId({}, { limits: { list: 'standard' } }, 'mt5'), 'standard');
  assert.equal(watchListId({}, { limits: { list: 'standard' } }, 'nt8'), 'standard');
});

test('a MetaTrader add-on with no forex row yet still gets forex checks, not MNQ ones', async () => {
  const { watchBlock } = await import(watchJs);
  const block = watchBlock(null, true, 'mt5');
  assert.ok(block.checks.length > 0);
  assert.ok(!block.checks.some((c) => /MNQ|MGC/.test(c.instrument)), 'the fallback must not send futures checks to MT5');
  const futures = watchBlock(null, true);
  assert.ok(futures.checks.some((c) => c.instrument === 'MNQ'), 'NinjaTrader keeps its own fallback');
});

test("the add-on's version says which platform it is", async () => {
  const { platformOfVersion } = await import(tiersJs);
  assert.equal(platformOfVersion('mt5-1.1.0'), 'mt5');
  assert.equal(platformOfVersion('mt4-1.0.0'), 'mt4');
  assert.equal(platformOfVersion('0.3.0'), 'nt8', 'the NinjaTrader add-on sends a bare version');
  assert.equal(platformOfVersion(undefined), 'nt8');
});

// Review finding (2026-11-17): band_ticks 20 on an MT5 tick (0.01 on gold and on US100.cash) is a $0.20 band where
// MGC's twin is $2.00, and 0.2 points where MNQ's is 5 - "at level" would practically never fire. Each forex
// check carries its band in price units, matched to its futures twin; EURUSD's 2 pips is what 20 points gave.
test('each forex levels check carries a band in price units, matched to its futures twin', async () => {
  const { FOREX_WATCH_LIST } = await import(watchJs);
  const band = Object.fromEntries(FOREX_WATCH_LIST.checks.filter((c) => c.template === 'levels').map((c) => [c.instrument, c.params.band_price]));
  assert.deepEqual(band, { XAUUSD: 2, US100: 5, EURUSD: 0.0002 });
});
