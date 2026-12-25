'use strict';
// Connector 1.0 Phase 4: the Elite and trial watch lists (the migration) and SLICE_B_CHECKS (connector-watch.js)
// must be the same list, and every check in it must be one the Connector and connector-ingest accept.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const watchJs = pathToFileURL(path.join(root, 'supabase', 'functions', '_shared', 'connector-watch.js')).href;
const sql = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20261113090000_watch_lists_slice_b.sql'), 'utf8');

test('the migration\'s slice B list is SLICE_B_CHECKS, check for check', async () => {
  const { SLICE_B_CHECKS } = await import(watchJs);
  const m = sql.match(/\|\| '(\[[\s\S]*?\])'::jsonb/);
  assert.ok(m, 'slice B JSON not found in the migration');
  assert.deepEqual(JSON.parse(m[1]), SLICE_B_CHECKS);
});

test('every slice B check is a known template with a valid id, and the full Elite list fits the Connector\'s 40', async () => {
  const { SLICE_B_CHECKS, DEFAULT_WATCH_LIST, SLICE_B, watchBlock } = await import(watchJs);
  for (const c of SLICE_B_CHECKS) assert.ok(SLICE_B.includes(c.template), c.id);
  const block = watchBlock({ v: 2, checks: DEFAULT_WATCH_LIST.checks.concat(SLICE_B_CHECKS) }, true);
  const n = 23 - SLICE_B_CHECKS.filter((c) => c.template === 'sfp' || c.template === 'adx').length; // 2026-11-20: sfp and adx are no longer sent
  assert.equal(block.checks.length, n);
  assert.ok(block.checks.length <= 40);
  assert.equal(new Set(block.checks.map((c) => c.id)).size, n);
  assert.deepEqual(SLICE_B_CHECKS.filter((c) => c.template === 'ema_cross' || c.template === 'adx').map((c) => c.instrument), ['MNQ', 'MNQ']);
});
