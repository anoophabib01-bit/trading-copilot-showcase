'use strict';
// ── THE 2026-09-30 FAILURE: AN EMPTY TABLE READ AS A FLAT ACCOUNT ──────────
// What happened, from the app's own records:
//
//   cap 4, oversizeGuard.enabled=true, TV_ALLOW_LIVE_ORDERS=1, chip GREEN.
//   13:01 UTC  size 10  (flags: oversize)
//   13:31 UTC  size  8  -$605.20
//   13:43 UTC  size  8  -$693.20
//   day       -$1,324.10, of which the two size-8s were -$1,298.40
//
// DATA/protocols/oversize-guard.jsonl has NOT ONE ROW between 12:33 and the end
// of the day. Not a reduction, not an alarm-only breach, not a blind read, not
// a stuck read. The guard was armed, able to act, and completely silent.
//
// The cause was not in the decision logic — every rule in oversize-guard.js
// behaved exactly as designed. TradingView painted the positions table's
// EMPTY-STATE PLACEHOLDER while a position was open, so the guard was handed a
// ZERO-ROW table; netPosition([]) returns null; and null meant "flat account,
// nothing to do". The app already KNEW better: the 10s account poll's G28 check
// logged, at 13:01:21, "positions table shows EMPTY while the filled-order walk
// nets 2 contract(s) — the order history says a position is open". That
// knowledge was never routed to the 5s watch the guard actually runs on, so two
// pollers held two different beliefs about whether the account was flat and the
// safety-critical one believed the weaker source.
//
// These tests pin the four properties that make it impossible to repeat:
//   1. An UNREADABLE read is refused and does not clear the outstanding latch.
//   2. server.js never hands evaluate() a bare null for an unproven empty table.
//   3. "ARMED" requires a RECENT SUCCESSFUL READ, not merely being switched on.
//   4. The chip ages its own information, so it cannot outlive the truth.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const og = require('../oversize-guard.js');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const CFG = { enabled: true, sizeCap: 4, confirmReads: 2, maxPerDay: 6, cooldownMs: 30000 };

// ── 1. the pure decision ───────────────────────────────────────────────────

test('an empty positions table folds to null — which is why null cannot mean flat', () => {
  assert.strictEqual(og.netPosition([]), null);
  assert.strictEqual(og.netPosition(null), null);
});

test('UNREADABLE is refused, and is not treated as a position', () => {
  const v = og.evaluate({ unreadable: true }, {}, CFG, 1000);
  assert.strictEqual(v.act, false);
  assert.match(v.reason, /UNREADABLE/);
});

test('THE REGRESSION: an unreadable read must NOT clear an outstanding reduction', () => {
  // This is the 2026-08-31 incident arriving through the new door. Contracts
  // are out, the position has not been seen to shrink, and then the table goes
  // dark. Clearing the latch here would license a SECOND reduction against the
  // same stale read — which is exactly how a LONG 5 became a SHORT 1.
  const latched = { sentQty: 3, sizeAtLastAction: 8, stale: true, lastSeenSize: 8, actionsToday: 1 };
  const unread = og.evaluate({ unreadable: true }, latched, CFG, 1000);
  assert.strictEqual(unread.state.sentQty, 3, 'the outstanding reduction must survive a dark panel');
  assert.strictEqual(unread.state.stale, true, 'the stuck latch must survive a dark panel');

  // A PROVEN flat is different, and must still release it — a new episode
  // always begins from flat, so the latch cannot outlive the position it was
  // set for.
  const flat = og.evaluate(null, latched, CFG, 1000);
  assert.strictEqual(flat.state.sentQty, 0);
  assert.strictEqual(flat.state.stale, false);
});

test('an unreadable read cannot be walked into an action by repetition', () => {
  // Confirming reads are the gate for ACTING. An unreadable read must never
  // count as one of them, or 20 dark polls would "confirm" a phantom.
  let st = {};
  for (let i = 0; i < 20; i++) {
    const v = og.evaluate({ unreadable: true }, st, CFG, 1000 + i * 5000);
    assert.strictEqual(v.act, false, 'must never act on an unreadable read');
    assert.strictEqual(v.state.confirmCount, 0, 'unreadable reads must not accumulate confirmations');
    st = v.state;
  }
});

test('a real oversize still acts — the fix must not have disarmed the guard', () => {
  const pos = { size: 8, side: 'LONG', symbol: 'MNQZ6' };
  const first = og.evaluate(pos, {}, CFG, 1000);
  assert.strictEqual(first.act, false, 'first read only confirms');
  const second = og.evaluate(pos, first.state, CFG, 6000);
  assert.strictEqual(second.act, true, 'the size-8 that cost -$693.20 must reduce');
  assert.strictEqual(second.reduceBy, 4, '8 over a cap of 4 sheds 4');
  assert.strictEqual(second.side, 'sell', 'reducing a long sells');
});

// ── 2. the wiring in server.js ─────────────────────────────────────────────

test('server.js has ONE arbiter of whether an empty table means flat', () => {
  assert.match(SRC, /function oversizeFlatUnprovenReason\(\)/,
    'the flat-vs-unreadable question must have exactly one answer in this process');
  assert.match(SRC, /oversizeFlatUnprovenReason[\s\S]{0,400}tvBrokerPositionsUnreadable/,
    'it must consult the G28 flag — the evidence the app already had on 2026-09-30 and did not use');
});

test('the guard path never hands evaluate() a bare null for an unproven empty table', () => {
  const i = SRC.indexOf('function enforceOversizeGuard(');
  assert.ok(i > 0);
  const body = SRC.slice(i, i + 3000);
  assert.match(body, /oversizeFlatUnprovenReason\(\)/,
    'enforceOversizeGuard must ask whether an empty table is really flat');
  assert.match(body, /unreadable:\s*true/,
    'and pass the unreadable marker instead of letting null read as "no position"');
});

test('an empty-while-open read is routed into the BLIND path, not the readable one', () => {
  const i = SRC.indexOf('function noteOversizePositionRead(');
  assert.ok(i > 0);
  const body = SRC.slice(i, SRC.indexOf('function oversizeConfig()'));
  assert.match(body, /const emptyWhileOpen = emptyTable \? oversizeFlatUnprovenReason\(\) : null;/);
  assert.match(body, /if \(rows && !emptyWhileOpen\)/,
    'a zero-row table whose flatness is unproven must NOT take the readable branch — that '
    + 'branch sets lastSeenSize 0 and resets blindReads, which is what painted the chip green');
  assert.match(body, /blindKind = emptyWhileOpen \? 'empty-while-open' : 'failed-read'/,
    'the two kinds of blindness need different sentences; they are different problems');
});

test('a down bridge reports blindness instead of returning silently', () => {
  const i = SRC.indexOf('async function pollTVPositions()');
  assert.ok(i > 0);
  const head = SRC.slice(i, i + 1600);
  assert.match(head, /noteOversizePositionRead\(null,/,
    'the mcpBridge.ready / tvConnected early return used to be bare, so a downed bridge left '
    + 'blindReads at 0 and the chip green');
});

// ── 2b. the OTHER two acting guards (2026-09-30) ──────────────────────────
// The oversize guard was not the only casualty. enforcePerTradeStop and
// enforcePositionProtection run on the same read and share the same test for
// "nothing open" (netPosition(rows) -> size === 0), so all three failed
// together for one reason. For those two it was worse than a skipped check:
// they RESET on flat, and position protection also calls clearProtectionAlerts
// — so an empty table tore down the protection of a position that was still on.

test('all three acting guards are gated by the same unproven-flat question', () => {
  const i = SRC.indexOf('async function pollTVPositions()');
  const body = SRC.slice(i, SRC.indexOf('function startTVPositionWatch()'));
  assert.match(body, /const flatUnproven = \(Array\.isArray\(rows\) && rows\.length === 0\) \? oversizeFlatUnprovenReason\(\) : null;/,
    'one gate, asked once, for every guard on this read');
  assert.match(body, /if \(flatUnproven\)/, 'and it must actually branch on it');
});

test('per-trade stop and position protection are HELD, not reset, on an unproven flat', () => {
  const i = SRC.indexOf('async function pollTVPositions()');
  const body = SRC.slice(i, SRC.indexOf('function startTVPositionWatch()'));
  // Both calls must sit inside the else branch of the gate, i.e. after it.
  const gate = body.indexOf('if (flatUnproven)');
  const perTrade = body.indexOf('enforcePerTradeStop(rows)');
  const protect = body.indexOf('enforcePositionProtection(rows)');
  assert.ok(gate > 0 && perTrade > gate,
    'enforcePerTradeStop must be gated — it resets perTradeStopState on a flat read');
  assert.ok(protect > gate,
    'enforcePositionProtection must be gated — it clears protection ALERTS on a flat read');
});

test('the oversize guard is still called on an unproven flat, so its state persists', () => {
  const i = SRC.indexOf('async function pollTVPositions()');
  const body = SRC.slice(i, SRC.indexOf('function startTVPositionWatch()'));
  const gate = body.indexOf('if (flatUnproven)');
  const over = body.indexOf('enforceOversizeGuard(rows)');
  assert.ok(over > 0 && over < gate,
    'enforceOversizeGuard takes the unreadable marker and needs the call to roll the day '
    + 'and persist its latch — it must NOT be skipped');
});

test('the skip is announced once per episode, not once per 5s tick', () => {
  assert.match(SRC, /let tvUnprovenFlatSkipLogged = false;/);
  assert.match(SRC, /if \(!tvUnprovenFlatSkipLogged\)/, 'latched so the alarm stays an alarm');
  assert.match(SRC, /tvUnprovenFlatSkipLogged = false;[\s\S]{0,200}paints rows again/,
    'and released when the table recovers, or the next episode is silent');
});

// ── 3. green must mean "I can see the account right now" ───────────────────

// oversizeGuardStatus() reads module-scope state, so it is extracted and run
// against injected state rather than re-typed here: a change to the real
// function has to fail this test.
function statusFn(watch, state, cfg, staleAfterMs) {
  // Slice from positionReadLiveness so the SHARED liveness primitive is the one
  // under test, not a re-typed copy — it is what all three guard chips compose.
  const a = SRC.indexOf('function positionReadLiveness() {');
  const b = SRC.indexOf('// Runtime arm/disarm.');
  assert.ok(a > 0 && b > a, 'could not locate positionReadLiveness/oversizeGuardStatus in server.js');
  const make = new Function(
    'oversizeWatch', 'oversizeState', 'oversizeConfig',
    'OVERSIZE_BLIND_READS_ALARM', 'OVERSIZE_STALE_READ_MS',
    // The real shared module (2026-10-01, P4). Injected rather than stubbed so these
    // tests exercise the same staleness rule the server runs, not a copy of it.
    'surfaceLiveness',
    SRC.slice(a, b) + '\nreturn oversizeGuardStatus;');
  return make(watch, state, () => cfg, 3, staleAfterMs, require('../core/surface-liveness'))();
}

const ABLE = { enabled: true, sizeCap: 4, canAct: true, maxPerDay: 6 };
const STALE_AFTER = 20000;
const freshWatch = (over) => Object.assign({
  lastReadAt: Date.now(), lastSeenSize: 0, lastSeenSymbol: null, lastRowCount: 0,
  blindReads: 0, blindSince: null, blindAnnounced: false, userDisabled: false,
}, over || {});

test('a fresh successful read reports ARMED', () => {
  const st = statusFn(freshWatch(), { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.mode, 'armed');
  assert.strictEqual(st.staleRead, false);
});

test('THE CORE FIX: no recent read means NOT armed, however healthy it looks', () => {
  // Every silent failure this guard has had shares this shape: configured on,
  // failure counter at 0, and no fresh read behind it. Counting failures can
  // only catch failures that route through the counter. This asks the opposite
  // question, which a dead watch cannot answer misleadingly.
  const st = statusFn(
    freshWatch({ lastReadAt: Date.now() - 5 * 60 * 1000, blindReads: 0 }),
    { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.mode, 'stale', 'five minutes without a read is not "armed"');
  assert.strictEqual(st.staleRead, true);
});

test('never having read at all is not armed either', () => {
  const st = statusFn(freshWatch({ lastReadAt: 0, lastSeenSize: null }), { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.mode, 'stale');
});

test('blind still outranks stale, and reports its kind', () => {
  const st = statusFn(
    freshWatch({ blindReads: 4, blindKind: 'empty-while-open', blindDetail: 'G28 says a position is open' }),
    { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.mode, 'blind');
  assert.strictEqual(st.blindKind, 'empty-while-open');
  assert.match(st.blindDetail, /position is open/);
});

test('OFF still outranks everything — a disarmed guard must never read as blind', () => {
  const st = statusFn(freshWatch({ userDisabled: true, blindReads: 9 }), { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.mode, 'off');
});

test('the status carries the staleness budget so the UI cannot invent its own', () => {
  const st = statusFn(freshWatch(), { actionsToday: 0 }, ABLE, STALE_AFTER);
  assert.strictEqual(st.staleAfterMs, STALE_AFTER);
});

test('the staleness window is derived from the watch cadence, not hardcoded', () => {
  assert.match(SRC, /const OVERSIZE_STALE_READ_MS = 4 \* TV_POSITION_WATCH_MS;/,
    'a hardcoded ms value drifts when the cadence changes, and this repo has already '
    + 'changed that cadence twice');
});

test('something pushes the status independently of the read path', () => {
  // The bug that hid this for a whole session: every status push originated
  // inside the READABLE branch, so the one state that most needs to reach the
  // screen was the one state that could not push itself.
  assert.match(SRC, /function startOversizeStatusHeartbeat\(\)/);
  assert.match(SRC, /startOversizeStatusHeartbeat\(\);/, 'and it must actually be started');
});

// ── 4. the chip ────────────────────────────────────────────────────────────

test('the chip ages its own information and expires the green state', () => {
  const UI = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  const i = UI.indexOf('function renderOversizeChip(');
  assert.ok(i > 0);
  const body = UI.slice(i, i + 4500);
  assert.match(body, /oversizeStatusAt/, 'it must know WHEN the status arrived');
  assert.match(body, /cannotSee/, 'and refuse green when it cannot see');
  assert.match(body, /og-stale/);
  assert.match(body, /ageSecTotal/, 'the read age belongs in the visible label, not only the tooltip');
  assert.match(UI, /setInterval\([\s\S]{0,80}renderOversizeChip\(\)[\s\S]{0,40}2000\)/,
    'a chip that only renders on an incoming message cannot report messages stopping');
});

test('the stale chip is styled as an alarm, not as a healthy state', () => {
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');
  assert.match(CSS, /#oversize-chip\.og-stale[\s\S]{0,220}var\(--red\)/,
    'og-stale must share the red alarm rule with og-blind/og-failed/og-stuck');
});
