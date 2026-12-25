'use strict';
// ── firm-packs.test.js (2026-09-29) ────────────────────────────────────────
// The disk half of the firm-rules work. Two things matter here beyond the
// plumbing:
//
//   1. THE BRIDGE. An install that has never heard of packs must keep working
//      off rules.json alone. If packFromLegacyRules() ever returns null for the
//      shipped rules.json, every existing user loses their floor silently.
//   2. THE SAFE DEFAULT. A legacy pack that cannot tell whether the daily loss
//      limit ends the DAY or ends the ACCOUNT must assume the account. The
//      first draft of that line was inverted, which is why it has its own test.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fp = require('../firm-packs.js');
const firmRules = require('../firm-rules.js');
const rules = require('../rules.json');

// ── listing and loading ────────────────────────────────────────────────────

test('listPacks finds the shipped packs and reports each one valid', () => {
  const list = fp.listPacks();
  assert.ok(list.length >= 2, 'expected the shipped packs');
  for (const row of list) {
    assert.strictEqual(row.valid, true, row.packId + ' invalid: ' + row.errors.join('; '));
  }
});

test('listPacks reports verified state per pack rather than hiding it', () => {
  // `verified` means ONE thing: this pack's numbers were read off the firm's own
  // published rules. It does NOT mean the trader is on this product — that is a
  // separate question the onboarding wizard answers, and conflating the two is
  // how an inference became a fact in rules.json in the first place.
  //
  // Every shipped pack is sourced as of 2026-09-29 (Apex, Tradeify, MFF,
  // Take Profit Trader, Topstep), so all of them are verified. The moment a
  // pack is added from memory rather than from a firm's help centre, this test
  // is the one that should stop it.
  const rows = fp.listPacks();
  let verifiedCount = 0;
  for (const r of rows) {
    const p = fp.loadPack(r.packId);
    if (p.verified === true) { verifiedCount++; continue; }
    // An unverified pack MAY ship - the Breakout crypto pack does, because its
    // two sources are competitors' comparison articles rather than the firm's
    // own rules page. What it may not do is be QUIET about that: it has to name
    // exactly what needs confirming and where. Silence about provenance is the
    // failure mode, not the absence of confirmation.
    assert.ok(typeof p._verified_comment === 'string' && p._verified_comment.length > 80,
      r.packId + ' is unverified and does not say what needs confirming');
    assert.match(p._verified_comment, /confirm/i,
      r.packId + ' does not name where to confirm its numbers');
  }
  assert.ok(verifiedCount >= 5, 'most shipped packs should be read off the firms own published rules');
});

test('both drawdown mechanics are represented, and the lock is per-pack', () => {
  // Three firms, three lock behaviours: Apex and MFF lock the floor at
  // start+100, Topstep at the start exactly, Take Profit Trader PRO at the
  // start on an INTRADAY floor. If this ever collapses to one value, someone
  // has turned a per-pack field back into a constant.
  const types = new Set();
  const locks = new Set();
  for (const row of fp.listPacks()) {
    const p = fp.loadPack(row.packId);
    types.add(p.drawdown.type);
    locks.add(p.drawdown.locksAtBalance);
  }
  assert.ok(types.has('end-of-day-trailing'), 'no EOD pack shipped');
  assert.ok(types.has('intraday-trailing'), 'no intraday pack shipped — the dangerous branch is untested against a real product');
  assert.ok(locks.size >= 2, 'every pack locks at the same balance — that is a constant wearing a field name');
});

test('loadPack returns a usable pack by id', () => {
  const p = fp.loadPack('apex-50k-eod-eval');
  assert.ok(p, 'pack did not load');
  assert.strictEqual(p.drawdown.type, 'end-of-day-trailing');
  assert.strictEqual(firmRules.validatePack(p).ok, true);
});

test('loadPack returns null for an unknown id rather than a half-built pack', () => {
  assert.strictEqual(fp.loadPack('no-such-firm'), null);
  assert.strictEqual(fp.loadPack(''), null);
  assert.strictEqual(fp.loadPack(null), null);
});

test('loadPack refuses a traversing id — this value arrives from a config file', () => {
  assert.strictEqual(fp.loadPack('../rules'), null);
  assert.strictEqual(fp.loadPack('..\\rules'), null);
  assert.strictEqual(fp.loadPack('sub/dir'), null);
});

test('an unparseable pack is listed as invalid, never silently dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
  try {
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
    const list = fp.listPacks(dir);
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].valid, false);
    assert.strictEqual(fp.loadPack('broken', dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── the back-compat bridge ─────────────────────────────────────────────────

test('THE BRIDGE: the shipped rules.json still yields a usable pack', () => {
  // If this ever returns null, every existing install loses its floor with no
  // error anywhere. This is the regression test for the whole migration story.
  const p = fp.packFromLegacyRules(rules);
  assert.ok(p, 'rules.json no longer synthesises a pack');
  assert.strictEqual(firmRules.validatePack(p).ok, true, 'the synthesised pack must validate');
  assert.strictEqual(p.startBalance, 50000);
  assert.strictEqual(p.drawdown.amount, 2000);
  assert.strictEqual(p.drawdown.type, 'end-of-day-trailing');
  assert.strictEqual(p.drawdown.locksAtBalance, 50100);
});

test('the synthesised pack computes the same floor as the real Apex pack', () => {
  const legacy = fp.packFromLegacyRules(rules);
  const real = fp.loadPack('apex-50k-eod-eval');
  const nets = [400, -150, 900];
  const a = firmRules.resolveDrawdown({ pack: legacy, dailyNets: nets, liveBalance: 51150 });
  const b = firmRules.resolveDrawdown({ pack: real, dailyNets: nets, liveBalance: 51150 });
  assert.strictEqual(a.floor, b.floor, 'the bridge must not change the number anyone sees today');
  assert.strictEqual(a.headroom, b.headroom);
});

test('a synthesised pack is never marked verified', () => {
  const p = fp.packFromLegacyRules(rules);
  assert.strictEqual(p.verified, false);
  assert.strictEqual(p.synthesised, true);
  assert.match(firmRules.describePack(p), /UNCONFIRMED/);
});

test('the start balance is recovered from the threshold pair when eval.start is absent', () => {
  const p = fp.packFromLegacyRules({
    firmLimits: { eodThresholdStart: 48000, eodThresholdDrawdown: 2000, eodThresholdLocksAt: 50100 },
  });
  assert.ok(p, 'no pack built');
  assert.strictEqual(p.startBalance, 50000, '48000 threshold + 2000 drawdown = a 50000 start');
});

test('rules with no usable firm numbers yield NO pack rather than a defaulted one', () => {
  assert.strictEqual(fp.packFromLegacyRules({}), null);
  assert.strictEqual(fp.packFromLegacyRules({ eval: { start: 50000 } }), null, 'a start with no drawdown is not a pack');
  assert.strictEqual(fp.packFromLegacyRules(null), null);
});

test('SAFE DEFAULT: an unstated daily-loss outcome is assumed to FAIL the account', () => {
  // The inverted first draft returned the gentle answer here. Being wrongly
  // cautious costs a session; being wrongly relaxed costs the account.
  const unstated = fp.packFromLegacyRules({
    eval: { start: 50000, maxDrawdown: 2000, drawdownType: 'end-of-day-trailing' },
    firmLimits: { dailyLossLimit: 1000 },
  });
  assert.strictEqual(unstated.dailyLoss.failsAccount, true, 'silence must not buy the gentler reading');

  const stated = fp.packFromLegacyRules({
    eval: { start: 50000, maxDrawdown: 2000, drawdownType: 'end-of-day-trailing' },
    firmLimits: { dailyLossLimit: 1000, dailyLossLimitFailsAccount: false },
  });
  assert.strictEqual(stated.dailyLoss.failsAccount, false, 'an explicit false must be honoured');

  const fatal = fp.packFromLegacyRules({
    eval: { start: 50000, maxDrawdown: 2000, drawdownType: 'end-of-day-trailing' },
    firmLimits: { dailyLossLimit: 1000, dailyLossLimitFailsAccount: true },
  });
  assert.strictEqual(fatal.dailyLoss.failsAccount, true, 'an explicit true must be honoured');
});

test('the shipped rules.json keeps the Apex reading: the DLL ends the day, not the account', () => {
  assert.strictEqual(fp.packFromLegacyRules(rules).dailyLoss.failsAccount, false);
});

test('an unrecognised legacy drawdown string is carried as unknown, not guessed', () => {
  const p = fp.packFromLegacyRules({
    eval: { start: 50000, maxDrawdown: 2000, drawdownType: 'whatever-the-firm-calls-it' },
  });
  assert.strictEqual(p.drawdown.type, 'whatever-the-firm-calls-it');
  const r = firmRules.resolveDrawdown({ pack: p, dailyNets: [], liveBalance: 50000 });
  assert.strictEqual(r.floor, null, 'an unknown type must produce no floor');
  assert.match(r.reason, /will not guess/);
});

test("the legacy 'end-of-day-close' spelling maps onto the computable type", () => {
  const p = fp.packFromLegacyRules({
    firmLimits: { eodThresholdStart: 48000, eodThresholdDrawdown: 2000, eodThresholdTrailsOn: 'end-of-day-close' },
  });
  assert.strictEqual(p.drawdown.type, 'end-of-day-trailing');
});

// ── resolveActivePack ──────────────────────────────────────────────────────

test('an explicit firmPackId wins and is reported as a real pack', () => {
  const r = fp.resolveActivePack({ rules: rules, cfg: { firmPackId: 'apex-50k-eod-eval' } });
  assert.strictEqual(r.source, 'pack');
  assert.strictEqual(r.pack.packId, 'apex-50k-eod-eval');
});

test('no firmPackId falls back to the legacy synthesis, and SAYS so', () => {
  const r = fp.resolveActivePack({ rules: rules, cfg: {} });
  assert.strictEqual(r.source, 'legacy');
  assert.ok(r.warnings.some(w => /synthesised/.test(w)), 'the trader must be told which numbers they are on');
});

test('a named-but-missing pack warns loudly instead of quietly serving another firm', () => {
  // The trader believes they configured a firm. Silently answering their
  // drawdown question with a different account's rules is the worst outcome.
  const r = fp.resolveActivePack({ rules: rules, cfg: { firmPackId: 'topstep-made-up' } });
  assert.ok(r.warnings.some(w => /could not be loaded/.test(w)));
  assert.strictEqual(r.requestedId, 'topstep-made-up');
  assert.strictEqual(r.source, 'legacy');
});

test('no pack and no usable rules yields source none, not a silent zero floor', () => {
  const r = fp.resolveActivePack({ rules: {}, cfg: {} });
  assert.strictEqual(r.source, 'none');
  assert.strictEqual(r.pack, null);
});

test('the active pack replaces the stale firm numbers in the rules', () => {
  const pack = fp.loadPack('lucidflex-25k-eod-eval');
  const out = fp.overlayPackOnRules({ eval: { start: 50000, maxDrawdown: 2000, profitTarget: 3000, startDate: '2026-07-08' }, firmLimits: { firm: 'Apex Trader Funding' } }, pack);
  assert.strictEqual(out.eval.start, 25000);
  assert.strictEqual(out.eval.maxDrawdown, 1000);
  assert.strictEqual(out.eval.profitTarget, 1250);
  assert.strictEqual(out.eval.maxContractsBroker, 20);
  assert.strictEqual(out.eval.startDate, '2026-07-08');
  assert.strictEqual(out.firmLimits.firm, 'Lucid Trading');
  assert.strictEqual(out.firmLimits.eodThresholdDrawdown, 1000);
  assert.strictEqual(out.firmLimits.eodThresholdStart, 24000);
});

test('no pack leaves the rules as they are', () => {
  const r = { eval: { start: 50000 } };
  assert.strictEqual(fp.overlayPackOnRules(r, null), r);
});
