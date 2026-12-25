'use strict';
// ── firm-rules.test.js (2026-09-29) ────────────────────────────────────────
// Pins the engine that lets this app serve a trader at ANY prop firm instead of
// the one account rules.json was written around.
//
// The load-bearing test in this file is "an intraday account is NEVER given the
// end-of-day walk". Everything else here is arithmetic; that one is the safety
// property. The EOD walk ignores intraday highs, so on an intraday-trailing
// account it always returns a floor at or BELOW the true one — it overstates
// headroom on the exact account type where overstating headroom ends the
// account. Returning nothing is recoverable. Returning a confident wrong number
// is not.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const fr = require('../firm-rules.js');
const accountFloor = require('../account-floor.js');

const PACKS_DIR = path.join(__dirname, '..', 'firm-packs');

function pack(over) {
  return Object.assign({
    packId: 'test-pack',
    category: 'futures',
    firm: 'Test Firm',
    product: 'Test 50K',
    startBalance: 50000,
    verified: true,
    source: 'https://example.test/rules',
    confirmedOn: '2026-09-29',
    drawdown: { type: 'end-of-day-trailing', amount: 2000, locksAtBalance: 50100 },
    dailyLoss: { limit: 1000, failsAccount: false, resetET: '18:00' },
  }, over || {});
}

// ── validatePack ───────────────────────────────────────────────────────────

test('a valid pack passes with no errors', () => {
  const v = fr.validatePack(pack());
  assert.strictEqual(v.ok, true, v.errors.join('; '));
  assert.deepStrictEqual(v.errors, []);
});

test('an unknown drawdown type is rejected, and the message names the legal set', () => {
  const v = fr.validatePack(pack({ drawdown: { type: 'trailing-ish', amount: 2000 } }));
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.some(e => /drawdown\.type/.test(e)), 'the type error is missing');
  assert.ok(v.errors.some(e => /intraday-trailing/.test(e)), 'the legal set must be named so the author can fix it');
});

test('a daily loss limit without failsAccount is rejected — the two outcomes are not the same', () => {
  // On Apex the DLL ends the DAY and the account survives; elsewhere the same
  // number FAILS the account. A pack that does not say which cannot be used to
  // tell a trader what happens next.
  const v = fr.validatePack(pack({ dailyLoss: { limit: 1000 } }));
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.some(e => /failsAccount/.test(e)));
});

test('a pack with no limit configured does not require failsAccount', () => {
  const v = fr.validatePack(pack({ dailyLoss: { limit: null } }));
  assert.strictEqual(v.ok, true, v.errors.join('; '));
});

test('an unverified pack is VALID but warns, and says so in its own description', () => {
  // Provenance is a warning, not an error: an unconfirmed pack is still usable,
  // but the caveat has to reach the trader's eyes, not sit in a JSON field.
  const p = pack({ verified: false });
  const v = fr.validatePack(p);
  assert.strictEqual(v.ok, true);
  assert.ok(v.warnings.some(w => /not marked verified/.test(w)));
  assert.match(fr.describePack(p), /UNCONFIRMED/);
});

test('a verified pack does not carry the unconfirmed banner', () => {
  assert.doesNotMatch(fr.describePack(pack()), /UNCONFIRMED/);
});

// ── static ─────────────────────────────────────────────────────────────────

test('a static floor never moves, whatever the account does', () => {
  const p = pack({ drawdown: { type: 'static', amount: 2000 } });
  const flat = fr.resolveDrawdown({ pack: p, dailyNets: [], liveBalance: 50000 });
  const rich = fr.resolveDrawdown({ pack: p, dailyNets: [5000, 3000], liveBalance: 58000, peakEquity: 58000 });
  assert.strictEqual(flat.floor, 48000);
  assert.strictEqual(rich.floor, 48000, 'a static floor must not ratchet with profit');
  assert.strictEqual(rich.headroom, 10000);
});

test('a static pack reports no peak — a caller must not mistake it for trailing', () => {
  const p = pack({ drawdown: { type: 'static', amount: 2000 } });
  assert.strictEqual(fr.resolveDrawdown({ pack: p, liveBalance: 51000 }).peak, null);
});

// ── end-of-day-trailing ────────────────────────────────────────────────────

test('the EOD floor ratchets on closed days and never falls', () => {
  const r = fr.resolveDrawdown({ pack: pack(), dailyNets: [500, -200], liveBalance: 50300 });
  // peak closing balance 50500 -> floor 48500, and the -200 day cannot lower it
  assert.strictEqual(r.floor, 48500);
  assert.strictEqual(r.peak, 50500);
  assert.strictEqual(r.headroom, 1800);
});

test('the EOD branch DELEGATES to account-floor.js rather than recomputing', () => {
  // One definition of the floor, not two that drift. Same inputs must give the
  // same number through both doors.
  const nets = [300, 450, -120, 900];
  const mine = fr.resolveDrawdown({ pack: pack(), dailyNets: nets, liveBalance: 51530 });
  const theirs = accountFloor.computeTrailingFloor({
    start: 50000, maxDrawdown: 2000, floorLocksAt: 50100, dailyNets: nets,
  });
  assert.strictEqual(mine.floor, theirs.floor);
  assert.strictEqual(mine.peak, theirs.peakBalance);
  assert.strictEqual(mine.locked, theirs.locked);
});

test('the EOD floor locks at locksAtBalance and stops following gains', () => {
  const r = fr.resolveDrawdown({ pack: pack(), dailyNets: [3000], liveBalance: 53000 });
  assert.strictEqual(r.floor, 50100, 'the floor must stop at the lock');
  assert.strictEqual(r.locked, true);
  assert.strictEqual(r.unlockBalance, 52100, 'the balance where headroom starts growing');
});

test('EOD without the closed-day nets returns nothing and says what it needs', () => {
  const r = fr.resolveDrawdown({ pack: pack(), liveBalance: 50000 });
  assert.strictEqual(r.floor, null);
  assert.deepStrictEqual(r.needs, ['dailyNets']);
});

test('a never-locking pack is not silently locked at start + 100', () => {
  // account-floor.js defaults floorLocksAt to start+100 whenever the value is
  // not finite, so passing Infinity for "never locks" would lock it $100 above
  // the start — the exact opposite. firm-rules passes a finite sentinel.
  const p = pack({ drawdown: { type: 'end-of-day-trailing', amount: 2000, locksAtBalance: null } });
  const r = fr.resolveDrawdown({ pack: p, dailyNets: [5000], liveBalance: 55000 });
  assert.strictEqual(r.floor, 53000, 'the floor must keep trailing when the pack never locks');
  assert.strictEqual(r.locked, false);
  assert.strictEqual(r.unlockBalance, null);
});

// ── intraday-trailing — THE SAFETY PROPERTY ────────────────────────────────

test('an intraday account is NEVER given the end-of-day walk', () => {
  // The whole reason this module exists. Closed-day nets are present and would
  // happily produce a number; it must refuse, because that number is always
  // too generous on this account type.
  const p = pack({ drawdown: { type: 'intraday-trailing', amount: 2000, locksAtBalance: 50100 } });
  const r = fr.resolveDrawdown({ pack: p, dailyNets: [500, -200], liveBalance: 50300 });
  assert.strictEqual(r.floor, null, 'a floor computed from closed days would overstate headroom');
  assert.strictEqual(r.headroom, null);
  assert.deepStrictEqual(r.needs, ['peakEquity']);
  assert.match(r.reason, /overstate headroom/);
  assert.strictEqual(r.type, 'intraday-trailing', 'the type must still be reported so the caller can say WHY');
});

test('the intraday floor follows peak EQUITY, including a high that was given back', () => {
  // The trade that runs +$800 and gives it all back has permanently moved the
  // floor. This is the mechanic that ends accounts and the one the old
  // single-field reader could not see at all.
  const p = pack({ drawdown: { type: 'intraday-trailing', amount: 2000, locksAtBalance: null } });
  const r = fr.resolveDrawdown({ pack: p, liveBalance: 50000, peakEquity: 50800 });
  assert.strictEqual(r.floor, 48800, 'the floor must hold the peak, not the closing balance');
  assert.strictEqual(r.headroom, 1200, 'headroom shrank by the give-back even though the balance is flat');
});

test('intraday and EOD disagree on the same day — and intraday is the stricter one', () => {
  // Same account, same session: the intraday floor must never be BELOW the EOD
  // floor. If this ever inverts, the engine is handing out free headroom.
  const nets = [0];
  const eod = fr.resolveDrawdown({
    pack: pack({ drawdown: { type: 'end-of-day-trailing', amount: 2000, locksAtBalance: null } }),
    dailyNets: nets, liveBalance: 50000,
  });
  const intra = fr.resolveDrawdown({
    pack: pack({ drawdown: { type: 'intraday-trailing', amount: 2000, locksAtBalance: null } }),
    liveBalance: 50000, peakEquity: 50800,
  });
  assert.strictEqual(eod.floor, 48000);
  assert.strictEqual(intra.floor, 48800);
  assert.ok(intra.floor >= eod.floor, 'the intraday floor must never sit below the EOD floor');
});

test('the intraday floor never falls below its opening value', () => {
  const p = pack({ drawdown: { type: 'intraday-trailing', amount: 2000, locksAtBalance: null } });
  const r = fr.resolveDrawdown({ pack: p, liveBalance: 49000, peakEquity: 49500 });
  assert.strictEqual(r.floor, 48000, 'a peak below the start cannot lower the opening floor');
});

test('the intraday floor locks too, when the pack says it does', () => {
  const p = pack({ drawdown: { type: 'intraday-trailing', amount: 2000, locksAtBalance: 50100 } });
  const r = fr.resolveDrawdown({ pack: p, liveBalance: 53000, peakEquity: 53000 });
  assert.strictEqual(r.floor, 50100);
  assert.strictEqual(r.locked, true);
});

// ── refusals ───────────────────────────────────────────────────────────────

test('an unknown type produces no floor and no guess', () => {
  const r = fr.resolveDrawdown({ pack: pack({ drawdown: { type: 'mystery', amount: 2000 } }) });
  assert.strictEqual(r.floor, null);
  assert.strictEqual(r.type, null);
  assert.match(r.reason, /will not guess/);
});

test('a missing balance leaves headroom null rather than computing against zero', () => {
  // Number(null) is 0, so a loose read would report headroom of -$48,000 and
  // stand the account down on nothing. Same discipline as account-floor.strictNum.
  const r = fr.resolveDrawdown({ pack: pack(), dailyNets: [] });
  assert.strictEqual(r.floor, 48000);
  assert.strictEqual(r.headroom, null);
});

// ── daily loss ─────────────────────────────────────────────────────────────

test('the daily loss limit carries failsAccount through untouched', () => {
  const survives = fr.resolveDailyLoss({ pack: pack(), dayPnl: -1000 });
  assert.strictEqual(survives.hit, true);
  assert.strictEqual(survives.failsAccount, false, 'Apex ends the day; the account survives');
  assert.strictEqual(survives.remaining, 0);

  const fatal = fr.resolveDailyLoss({
    pack: pack({ dailyLoss: { limit: 1000, failsAccount: true } }), dayPnl: -1000,
  });
  assert.strictEqual(fatal.failsAccount, true, 'elsewhere the same number ends the ACCOUNT');
});

test('remaining daily loss is reported while the day is still alive', () => {
  const r = fr.resolveDailyLoss({ pack: pack(), dayPnl: -400 });
  assert.strictEqual(r.hit, false);
  assert.strictEqual(r.remaining, 600);
});

test('a winning day does not consume daily loss allowance', () => {
  const r = fr.resolveDailyLoss({ pack: pack(), dayPnl: 750 });
  assert.strictEqual(r.hit, false);
  assert.strictEqual(r.remaining, 1000);
});

test('no configured limit is reported as null, never as unlimited-and-fine', () => {
  const r = fr.resolveDailyLoss({ pack: pack({ dailyLoss: { limit: null } }), dayPnl: -5000 });
  assert.strictEqual(r.limit, null);
  assert.strictEqual(r.hit, false);
  assert.strictEqual(r.remaining, null, 'null means not configured — a caller must not read it as headroom');
});

// ── the shipped packs ──────────────────────────────────────────────────────

test('every pack shipped in firm-packs/ validates', () => {
  const files = fs.readdirSync(PACKS_DIR).filter(f => f.endsWith('.json'));
  assert.ok(files.length > 0, 'no packs found');
  for (const f of files) {
    const p = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, f), 'utf8'));
    const v = fr.validatePack(p);
    assert.strictEqual(v.ok, true, f + ' is invalid: ' + v.errors.join('; '));
    assert.ok(fr.DRAWDOWN_TYPES.includes(p.drawdown.type), f + ' has an unknown drawdown type');
    assert.strictEqual(p.packId, path.basename(f, '.json'), f + ': packId must match the filename');
  }
});

test('the Apex pack reproduces the numbers rules.json already proved', () => {
  const p = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, 'apex-50k-eod-eval.json'), 'utf8'));
  const rules = require('../rules.json');
  const fl = rules.firmLimits || {};
  assert.strictEqual(p.drawdown.amount, fl.eodThresholdDrawdown, 'drawdown drifted from rules.json');
  assert.strictEqual(p.drawdown.locksAtBalance, fl.eodThresholdLocksAt, 'lock drifted from rules.json');
  assert.strictEqual(p.dailyLoss.limit, fl.dailyLossLimit, 'daily loss drifted from rules.json');
  assert.strictEqual(p.dailyLoss.failsAccount, fl.dailyLossLimitFailsAccount, 'the survives-vs-fails flag drifted');
  assert.strictEqual(p.profitTarget, fl.profitTarget, 'profit target drifted from rules.json');
});
