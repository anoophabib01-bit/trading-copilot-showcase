// node --test test/seed-balance.test.js
// Step 6 of the post-soak plan (2026-11-20): a desk first seen part-way through an evaluation computed its floor
// as if the trader had never traded, and so showed MORE room than they had. seed-balance.js has the full story.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { seedDecision, seedOf } = require('../seed-balance');
const { buildPpState } = require('../pp-state');

const ok = { meta: {}, ledger: {}, flat: true, tradesToday: 0, realizedToday: 0, balance: 51234.56, nowIso: '2026-11-20T03:00:00.000Z' };

// ── when a seed is taken ─────────────────────────────────────────────────────────────────────────────────────
test('a new, flat, trade-free account with a trusted balance is seeded once', () => {
  assert.deepEqual(seedDecision(ok), { seedBalance: 51234.56, seededAt: '2026-11-20T03:00:00.000Z', seedSource: 'broker-first-flat' });
});

test('an account that already has closed days is left exactly as it is', () => {
  assert.equal(seedDecision({ ...ok, ledger: { '2026-11-18': { net: 120 } } }), null);
});

test('never twice', () => {
  assert.equal(seedDecision({ ...ok, meta: { seedBalance: 50000 } }), null);
});

test('not while a trade is open — floating P&L is not a balance', () => {
  assert.equal(seedDecision({ ...ok, flat: false }), null);
  assert.equal(seedDecision({ ...ok, flat: undefined }), null, 'unknown is not flat');
});

test('not after a trade today — it would be counted again when the day closes', () => {
  assert.equal(seedDecision({ ...ok, tradesToday: 1 }), null);
  assert.equal(seedDecision({ ...ok, tradesToday: null }), null, 'an unknown count is not zero');
});

test('not when the broker says money moved today, even if the trade count missed it', () => {
  assert.equal(seedDecision({ ...ok, realizedToday: -84.08 }), null);
  assert.notEqual(seedDecision({ ...ok, realizedToday: 0.4 }), null, 'cents of rounding are not a trade, so it still seeds');
});

test('not without a trusted balance for this account', () => {
  for (const balance of [null, undefined, NaN, 0, -5]) assert.equal(seedDecision({ ...ok, balance }), null, String(balance));
});

test('seedOf reads only a real positive number, so "already seeded" means one thing everywhere', () => {
  assert.equal(seedOf({ seedBalance: 50100.5 }), 50100.5);
  for (const v of [undefined, null, '', '50000', 0, -1, NaN]) assert.equal(seedOf({ seedBalance: v }), null, JSON.stringify(v));
});

// ── what a seed does to the account math (through the real buildPpState) ─────────────────────────────────────
function desk({ seed, ledger, size = '50K', packId } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-seed-'));
  const dir = path.join(d, 'accounts', 's1');
  fs.mkdirSync(dir, { recursive: true });
  if (seed != null) fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ seedBalance: seed }));
  if (ledger) fs.writeFileSync(path.join(dir, 'balance_ledger.json'), JSON.stringify(ledger));
  const cfg = { acctSlots: [{ id: 's1', name: 'A', size, stage: 'EVAL' }], activeSlotId: 's1', mode: 'eval' };
  if (packId) cfg.firmPackId = packId;
  return (brokerBalance) => buildPpState(d, cfg, { brokerBalance, rules: {}, mode: 'eval' });
}

test('NO seed: today\'s behaviour, unchanged — floor from day one', () => {
  const st = desk({})(51200);
  assert.equal(st.accounts[0].floor, 48000, '50K: start 50,000 - buffer 2,000');
});

test('joined part-way UP: the floor trails from where they were, so the room shrinks to something real', () => {
  // 50K eval, joined at 50,050. Unseeded the screen said floor 48,000 (room 2,050); seeded it says 48,050.
  const st = desk({ seed: 50050 })(50050);
  assert.equal(st.accounts[0].floor, 48050);
  assert.ok(st.accounts[0].floor > 48000, 'tighter than the unseeded floor — less room shown, never more');
});

test('joined part-way DOWN: the floor does not drop below where it started', () => {
  // Joined at 49,200. A trailing floor never falls, so it stays at 48,000 — exactly the unseeded answer.
  assert.equal(desk({ seed: 49200 })(49200).accounts[0].floor, 48000);
});

test('joined far UP: the floor still stops at the lock', () => {
  assert.equal(desk({ seed: 53000 })(53000).accounts[0].floor, 50100, 'locked at start + 100');
});

test('the seed is never looser than the unseeded floor, across the whole range', () => {
  for (let s = 45000; s <= 56000; s += 250) {
    const seeded = desk({ seed: s })(s).accounts[0].floor;
    assert.ok(seeded >= 48000, `seed ${s}: floor ${seeded}`);
  }
});

test('day one shows no false drift — the overnight soak\'s 47,487 "drift" on a fresh desk', () => {
  const st = desk({ seed: 51200 })(51200);
  assert.equal(st.accounts[0].drift, 0);
  assert.equal(desk({})(51200).accounts[0].drift, 1200, 'unseeded: the whole carried-in gain reads as drift');
});

test('later days still add on top of the seed', () => {
  const st = desk({ seed: 51000, ledger: { '2026-11-20': { net: 300 } } })(51300);
  assert.equal(st.accounts[0].drift, 0, 'seed 51,000 + 300 = the broker\'s 51,300');
});

test('the seed is NOT a trading day: payout-qualifying days and the day list are untouched', () => {
  const st = desk({ seed: 52000 })(52000);
  assert.equal(st.clock && st.clock.funded ? st.clock.funded.have : 0, 0, 'a +2,000 carried-in balance is not a qualifying day');
  assert.equal((st.days || []).filter((d) => d.iso).length, 0, 'no day appears in the calendar');
});

test('target stays tied to the account\'s own start, not to where they joined', () => {
  assert.equal(desk({ seed: 51500 })(51500).accounts[0].target, desk({})(51500).accounts[0].target);
});

// ── forex: the % packs ───────────────────────────────────────────────────────────────────────────────────────
test('forex, end-of-day trailing (FTMO 1-Step): the floor trails from the seed', () => {
  const un = desk({ size: '100K', packId: 'ftmo-1step-100k' })(103000).accounts[0].floor;
  const se = desk({ size: '100K', packId: 'ftmo-1step-100k', seed: 103000 })(103000).accounts[0].floor;
  assert.equal(un, 90000, 'unseeded: 10% under the 100,000 start');
  assert.equal(se, 93000, 'seeded: 10% under where they joined');
});

test('forex, STATIC drawdown (FTMO 2-Step): a seed changes nothing, because that floor never moves', () => {
  const un = desk({ size: '100K', packId: 'ftmo-2step-100k' })(103000).accounts[0].floor;
  const se = desk({ size: '100K', packId: 'ftmo-2step-100k', seed: 103000 })(103000).accounts[0].floor;
  assert.equal(se, un);
  assert.equal(se, 90000);
});

// ── the server wiring ────────────────────────────────────────────────────────────────────────────────────────
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');

test('the poll offers a seed right after it sets the trusted balance, and cannot fail over it', () => {
  assert.match(SERVER, /global\.__ppRawBrokerBalance = balance;[^\n]*\n\s+if \(balance != null\) \{ try \{ maybeSeedSlot\(isFlat\); \} catch \(e\)/);
});

test('it seeds only from the TRUSTED balance, and stops looking once an account is settled', () => {
  const fn = SERVER.slice(SERVER.indexOf('function maybeSeedSlot('), SERVER.indexOf('\n}\n', SERVER.indexOf('function maybeSeedSlot(')));
  assert.match(fn, /balance: ppTrustedBrokerBalance\(\)/, 'never the raw figure: that could be another account');
  assert.match(fn, /if \(!slotId \|\| seedSettled\.has\(slotId\)\) return;/, 'no file reads per poll once settled');
  assert.match(fn, /seedSettled\.add\(slotId\)/);
});
