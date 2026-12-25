// node --test test/two-desks.test.js
// Forex desk F7 (2026-11-17, design section 6): two desks per user, one per market. The pure helpers are tested in
// supabase/functions/_shared/desk-fleet.test.mjs and website/admin-src/app/desk-market.test.mjs; this pins the
// wiring a refactor could quietly undo: each desk reads only its own market, a forex desk never touches the futures
// desk's row or state file, and a MetaTrader hello wakes the forex desk.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const SQL = read('supabase/migrations/20261117130000_two_desks.sql');
const fnBody = (name) => { const a = SQL.indexOf('create or replace function public.' + name + '('); return SQL.slice(a, SQL.indexOf('end $$;', a)); };

test('the migration: market column, one desk per user per market, re-runnable', () => {
  assert.match(SQL, /add column if not exists market text not null default 'futures'/);
  assert.match(SQL, /check \(market in \('futures', 'forex'\)\)/);
  assert.match(SQL, /primary key \(user_id, market\)/);
  assert.match(SQL, /if not exists \(select 1 from pg_constraint where conname = 'desks_market_check'\)/);
});

test('each desk read returns only its own market', () => {
  for (const f of ['desk_events', 'desk_results', 'desk_status', 'desk_rules']) {
    const b = fnBody(f);
    assert.match(b, /fx boolean := public\.desk_market\(p_key\) = 'forex'/, f);
    assert.match(b, /\) = fx/, f + ' filters by the market');
  }
  assert.match(fnBody('desk_events'), /e\.account, ''\) ~ '\^\[0-9\]\+@\[\^\[:space:\]\]'/);
  assert.match(fnBody('desk_rules'), /t\.account, ''\) ~ '\^\[0-9\]\+@\[\^\[:space:\]\]'/);
  assert.match(fnBody('desk_results'), /addon_version from public\.connector_status s where s\.connector_id = w\.connector_id\), ''\) ~ '\^mt\[45\]-'/);
  assert.match(fnBody('desk_status'), /s\.addon_version, ''\) ~ '\^mt\[45\]-'/);
});

test('admin_desks keeps one row per account: desk = the futures desk, the forex desk inside it', () => {
  const b = fnBody('admin_desks');
  assert.match(b, /from public\.desks d where d\.user_id = u\.id and d\.market = 'futures'\),/);
  assert.match(b, /when fu\.j is not null then fu\.j \|\| jsonb_build_object\('forex', fx\.j\)/);
  // 7a7d3937: a forex desk with no futures desk still shows, under `forex` only (no futures keys).
  assert.match(b, /when fx\.j is not null then jsonb_build_object\('forex', fx\.j\) end/);
});

// Each desks query goes through byMarket/onMarket (desk-fleet.js), so the functions work either side of migration
// 20261117130000: with the column they name the market, without it they fall back to the old single (futures) desk.
test('desk-wake: every single-desk read or write names the market, and survives a missing market column', () => {
  const src = read('supabase/functions/desk-wake/index.ts');
  const lines = src.split('\n').filter((l) => /from\('desks'\)/.test(l) && /eq\('user_id'/.test(l));
  assert.ok(lines.length >= 5);
  for (const l of lines) assert.match(l, /byMarket\(.*onMarket\(db\.from\('desks'\).*, m, /, l.trim());
  assert.match(src, /byMarket\(market, \(m\) => db\.from\('desks'\)\.upsert\(m \? \{ \.\.\.row, market \} : row\)\)/);
  assert.match(src, /serviceName\(userId, market\)/);
  for (const l of src.split('\n').filter((x) => /from\('desks'\)/.test(x) && /market/.test(x))) assert.match(l, /byMarket\(/, l.trim());
});

test('desk-state: the forex desk has its own state file and touches only its own row', () => {
  const src = read('supabase/functions/desk-state/index.ts');
  assert.match(src, /market === 'forex' \? `\$\{user\}\/forex\/state\.tar\.gz` : `\$\{user\}\/state\.tar\.gz`/);
  for (const l of src.split('\n').filter((x) => /from\('desks'\)/.test(x))) assert.match(l, /byMarket\(market, \(m\) => onMarket\(.*, m, market\)\)/, l.trim());
});

test('connector-ingest: each market that said hello wakes its own desk', () => {
  const src = read('supabase/functions/connector-ingest/index.ts');
  assert.match(src, /for \(const m of marketsForHellos\(helloDatas\)\) \{ try \{ await maybeWakeDesk\(c\.user_id, ent, m\);/);
  assert.match(src, /byMarket\(market, \(m\) => onMarket\(db\.from\('desks'\)\.select\('state, service_id'\)\.eq\('user_id', userId\), m, market\)\.maybeSingle\(\)\)/);
  assert.match(src, /body: JSON\.stringify\(\{ action: 'wake', user_id: userId, market \}\)/);
});

test('Desk tab: reads desks only through myDesks, which works before the market column exists', () => {
  const src = read('website/admin-src/app/app.js');
  const reads = src.split('\n').filter((l) => /from\('desks'\)/.test(l));
  assert.equal(reads.length, 2, 'only the two queries inside myDesks');
  assert.match(src, /async function myDesks\(cols\) \{\n  const r = await sb\.from\('desks'\)\.select\(cols \+ ', market'\)/);
  assert.match(src, /if \(r\.error && \/market\/i\.test\(String\(r\.error\.message \|\| ''\)\)\) return q\(sb\.from\('desks'\)\.select\(cols\)\.eq\('user_id', me\.id\)\);/);
});
