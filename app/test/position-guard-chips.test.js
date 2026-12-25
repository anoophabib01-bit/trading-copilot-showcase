'use strict';
// ── THE TWO SIBLING GUARD CHIPS (2026-09-30) ───────────────────────────────
// On 2026-09-30 three protections went blind together off ONE bad positions
// read — the broker's table painted its empty-state placeholder while a real
// position was open, and every guard riding that read took a zero-row table for
// a flat account:
//
//   oversize guard       let 10, 8 and 8 lots past a cap of 4  (-$1,298.40)
//   per-trade stop       never checked the -$300 cap
//   G32 protection       never enforced its band, AND cleared the live
//                        position's protection alerts on the way past
//
// Exactly ONE of the three had a chip. The titlebar therefore showed a single
// green badge over three dead protections, which is worse than showing nothing
// because it actively licensed the trades.
//
// These tests pin the contract the two new chips keep:
//   1. Their liveness is ONE fact, shared with the size guard — not three
//      slightly different computations that can disagree.
//   2. GREEN requires a recent SUCCESSFUL read, never a config flag.
//   3. Each guard's own extra way of being useless is reported distinctly:
//      'blind-pnl' (the P&L field it needs is unreadable while the position
//      rows read fine), 'not-running' (reads land, the guard never decides),
//      'close-failed' / 'fired-still-open' (it acted and the order did not take).
//   4. 'alarm-only' is NOT a failure — it still shouts, and painting it red
//      would train him to ignore the colour.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

// The status functions read module scope, so they are extracted and run against
// injected state rather than re-typed here: a change to the real functions has
// to fail these tests.
const SLICE_FROM = 'function positionReadLiveness() {';
const SLICE_TO = 'let oversizeHeartbeatTimer = null;';

function build(env) {
  const a = SRC.indexOf(SLICE_FROM);
  const b = SRC.indexOf(SLICE_TO);
  assert.ok(a > 0 && b > a, 'could not locate the guard-status block in server.js');
  const names = [
    'oversizeWatch', 'oversizeState', 'oversizeConfig', 'getActiveRules',
    'positionProtection', 'currentMode', 'perTradeStopWatch', 'perTradeStopState',
    'positionProtectionWatch', 'positionProtectionState',
    'OVERSIZE_BLIND_READS_ALARM', 'OVERSIZE_STALE_READ_MS',
    // The real shared module (2026-10-01, P4). Injected rather than stubbed so these
    // tests exercise the same staleness rule the server runs, not a copy of it.
    'surfaceLiveness',
    // referenced only inside functions these tests never call
    'send', 'broadcast', 'telegramBot', 'fs', 'path', 'DATA_DIR', 'dayRollup', 'console',
  ];
  const make = new Function(...names,
    SRC.slice(a, b)
    + '\nreturn { positionReadLiveness, guardMode, guardNotRunning, '
    + 'oversizeGuardStatus, perTradeStopStatus, positionProtectionStatus };');
  return make(...names.map((n) => env[n]));
}

const STALE_AFTER = 20000;

// The heartbeat's full body, bounded by the next top-level declaration rather
// than by a fixed character count. A fixed window is a dependency on how much
// prose sits inside the function, which is exactly how the assertion in
// test/oversize-wiring.test.js broke on 2026-09-30.
function heartbeatBody() {
  const a = SRC.indexOf('function startOversizeStatusHeartbeat()');
  const b = SRC.indexOf('const SILENT_GUARD_MODES = new Set(');
  assert.ok(a > 0 && b > a, 'could not bound startOversizeStatusHeartbeat');
  return SRC.slice(a, b);
}

// canAct is read from the ambient process.env.TV_ALLOW_LIVE_ORDERS (only the
// "START PAYOUTPARTNER (LIVE ORDERS).bat" launcher sets it), so a test that wants a
// definite ARMED vs ALARM-ONLY must state which it means and put the
// environment back. This repo has already had one red test from an ambient-env
// key leaking between cases.
function withLiveOrders(on, fn) {
  const had = Object.prototype.hasOwnProperty.call(process.env, 'TV_ALLOW_LIVE_ORDERS');
  const prev = process.env.TV_ALLOW_LIVE_ORDERS;
  if (on) process.env.TV_ALLOW_LIVE_ORDERS = '1';
  else delete process.env.TV_ALLOW_LIVE_ORDERS;
  try { return fn(); } finally {
    if (had) process.env.TV_ALLOW_LIVE_ORDERS = prev;
    else delete process.env.TV_ALLOW_LIVE_ORDERS;
  }
}

function env(over) {
  const o = over || {};
  return Object.assign({
    oversizeWatch: Object.assign({
      lastReadAt: Date.now(), lastSeenSize: 0, lastSeenSymbol: null, lastRowCount: 0,
      blindReads: 0, blindSince: null, blindKind: null, blindDetail: null,
      blindAnnounced: false, userDisabled: false,
    }, o.oversizeWatch || {}),
    oversizeState: { actionsToday: 0 },
    oversizeConfig: () => ({ enabled: true, sizeCap: 4, canAct: true, maxPerDay: 6 }),
    getActiveRules: () => Object.assign({ perTradeMaxLoss: 300, autoProtection: {} }, o.rules || {}),
    positionProtection: {
      resolveAutoProtection: () => Object.assign(
        { enabled: true, stopLossUsd: 200, takeProfitUsd: 600 }, o.autoProtection || {}),
    },
    currentMode: 'funded',
    perTradeStopWatch: Object.assign({
      lastEvalAt: Date.now(), size: 0, symbol: null, unrealised: null, pnlReadable: false,
    }, o.perTradeStopWatch || {}),
    perTradeStopState: Object.assign({ key: null, breachFired: false, blindFired: false },
      o.perTradeStopState || {}),
    positionProtectionWatch: Object.assign({
      lastEvalAt: Date.now(), size: 0, symbol: null, unrealised: null, pnlReadable: false,
      levels: null, levelSource: null,
    }, o.positionProtectionWatch || {}),
    positionProtectionState: Object.assign({
      key: null, attempted: false, blindFired: false, closeFailures: 0, peakUsd: null,
      levels: null, order: null,
    }, o.positionProtectionState || {}),
    OVERSIZE_BLIND_READS_ALARM: 3,
    OVERSIZE_STALE_READ_MS: STALE_AFTER,
    surfaceLiveness: require('../core/surface-liveness'),
    send() {}, broadcast() {}, telegramBot: { notify() {} },
    fs, path, DATA_DIR: '', dayRollup: { tradingDayKey: () => '2026-09-30' },
    console: { log() {}, warn() {}, error() {} },
  }, o.top || {});
}

// ── 1. one read, one liveness truth ───────────────────────────────────────

test('all three guards read their liveness from the SAME primitive', () => {
  // Two surfaces computing "is it watching" two ways is how the size guard's
  // chip and the Protocols tab disagreed about the same guard on the same
  // afternoon. There must be exactly one definition.
  assert.match(SRC, /function positionReadLiveness\(\)/);
  const block = SRC.slice(SRC.indexOf(SLICE_FROM), SRC.indexOf(SLICE_TO));
  for (const fn of ['oversizeGuardStatus', 'perTradeStopStatus', 'positionProtectionStatus']) {
    const i = block.indexOf('function ' + fn + '(');
    assert.ok(i > 0, fn + ' must live in the shared block');
    const body = block.slice(i, i + 2200);
    assert.match(body, /positionReadLiveness\(\)/, fn + ' must compose the shared liveness');
  }
});

test('the shared liveness reports never-read as stale, not as healthy', () => {
  const g = build(env({ oversizeWatch: { lastReadAt: 0, lastSeenSize: null } }));
  const live = g.positionReadLiveness();
  assert.strictEqual(live.neverRead, true);
  assert.strictEqual(live.stale, true, 'a guard that has never seen the account never protected it');
  assert.strictEqual(live.lastReadAgeMs, null, 'and must not report a fake age of 0');
});

test('blind outranks stale in the shared ladder', () => {
  const g = build(env({ oversizeWatch: { blindReads: 4, lastReadAt: Date.now() - 600000 } }));
  const live = g.positionReadLiveness();
  assert.strictEqual(live.blind, true);
  assert.strictEqual(live.stale, false, 'blind says more about the cause, so it wins');
  assert.strictEqual(g.guardMode({ armed: true, live, canAct: true }), 'blind');
});

test('guardMode: nothing a guard did earlier outranks "it cannot see right now"', () => {
  const g = build(env());
  const blindLive = { blind: true, stale: false, staleAfterMs: STALE_AFTER };
  const staleLive = { blind: false, stale: true, staleAfterMs: STALE_AFTER };
  const okLive = { blind: false, stale: false, staleAfterMs: STALE_AFTER };
  assert.strictEqual(g.guardMode({ armed: true, live: blindLive, canAct: true, extra: 'close-failed' }), 'blind');
  assert.strictEqual(g.guardMode({ armed: true, live: staleLive, canAct: true, extra: 'close-failed' }), 'stale');
  assert.strictEqual(g.guardMode({ armed: true, live: okLive, canAct: true, extra: 'close-failed' }), 'close-failed');
  assert.strictEqual(g.guardMode({ armed: false, live: blindLive, canAct: true }), 'off',
    'a guard that is not configured on must never read as blind');
});

// ── 2. per-trade stop ─────────────────────────────────────────────────────

// 2026-11-20: the app places no orders, so a configured guard on a fresh read is ALARM-ONLY whatever the
// environment says: it detects the breach and warns. Still a protection, so still not a fault.
test('per-trade stop: a fresh read with a cap configured reports ALARM-ONLY, live-orders switch or not', () => {
  for (const on of [true, false]) {
    withLiveOrders(on, () => {
      const st = build(env()).perTradeStopStatus();
      assert.strictEqual(st.mode, 'alarm-only');
      assert.strictEqual(st.canAct, false);
      assert.strictEqual(st.cap, 300);
      assert.strictEqual(st.configured, true);
    });
  }
});

test('per-trade stop: no cap configured is OFF, not armed', () => {
  const g = build(env({ rules: { perTradeMaxLoss: 0 } }));
  const st = g.perTradeStopStatus();
  assert.strictEqual(st.mode, 'off');
  assert.strictEqual(st.cap, null, 'it must not quote a cap it is not enforcing');
});

test('THE 2026-09-30 SHAPE: a stale positions read means NOT armed', () => {
  const g = build(env({ oversizeWatch: { lastReadAt: Date.now() - 5 * 60 * 1000 } }));
  const st = g.perTradeStopStatus();
  assert.strictEqual(st.mode, 'stale');
  assert.notStrictEqual(st.mode, 'armed');
});

test('per-trade stop: position open but P&L unreadable is its OWN blindness', () => {
  // The 2026-09-03 shape: "the guard present, blind, and silent". The position
  // rows read perfectly; the field it needs to compare against the cap does not.
  // The shared read liveness cannot see this, so the guard must report it.
  const g = build(env({
    perTradeStopWatch: { size: 8, symbol: 'MNQZ6', unrealised: null, pnlReadable: false },
  }));
  const st = g.perTradeStopStatus();
  assert.strictEqual(st.mode, 'blind-pnl');
  assert.strictEqual(st.pnlBlind, true);
  assert.strictEqual(st.inPosition, true);
});

test('per-trade stop: a readable P&L inside the cap is plain ALARM-ONLY', () => {
  withLiveOrders(true, () => {
    const st = build(env({
      perTradeStopWatch: { size: 4, symbol: 'MNQZ6', unrealised: -120, pnlReadable: true },
    })).perTradeStopStatus();
    assert.strictEqual(st.mode, 'alarm-only');
    assert.strictEqual(st.unrealised, -120);
  });
});

test('per-trade stop: flat means no P&L to report, not a stale one', () => {
  withLiveOrders(true, () => {
    const st = build(env({
      perTradeStopWatch: { size: 0, unrealised: null, pnlReadable: false },
    })).perTradeStopStatus();
    assert.strictEqual(st.inPosition, false);
    assert.strictEqual(st.pnlBlind, false, 'flat is not blind — there is nothing to read');
    assert.strictEqual(st.mode, 'alarm-only');
  });
});

// 2026-11-20: nothing is ever submitted, so an open position after the alarm is the expected state, never a
// "fired but did not take" fault.
test('per-trade stop: an open position after the alarm is not reported as a failed close', () => {
  const g = build(env({
    perTradeStopWatch: { size: 8, symbol: 'MNQZ6', unrealised: -400, pnlReadable: true },
    perTradeStopState: { key: 'MNQZ6|LONG', breachFired: true },
  }));
  const st = withLiveOrders(true, () => g.perTradeStopStatus());
  assert.strictEqual(st.mode, 'alarm-only');
  assert.strictEqual(st.firedStillOpen, false);
});

test('per-trade stop: in alert mode an alarm with the trade still open is the guard working, not a failure', () => {
  // 2026-11-04: alert mode submits nothing, so the position staying open after the
  // alarm is expected. Reporting it as fired-still-open put a red NOT PROTECTING
  // banner over every alarm-only breach.
  const g = build(env({
    perTradeStopWatch: { size: 8, symbol: 'MNQZ6', unrealised: -400, pnlReadable: true },
    perTradeStopState: { key: 'MNQZ6|LONG', breachFired: true },
  }));
  const st = withLiveOrders(false, () => g.perTradeStopStatus());
  assert.notStrictEqual(st.mode, 'fired-still-open');
  assert.strictEqual(st.firedStillOpen, false);
});

test('per-trade stop: reads landing but the guard never deciding is NOT-RUNNING', () => {
  // Catches the guard throwing on every tick (pollTVPositions catches and warns,
  // so the loop survives and the guard does nothing) or being gated out of the
  // call. Both look exactly like health from the config.
  const g = build(env({ perTradeStopWatch: { lastEvalAt: Date.now() - 60000 } }));
  const st = g.perTradeStopStatus();
  assert.strictEqual(st.mode, 'not-running');
  assert.strictEqual(st.notRunning, true);
});

test('not-running is NOT claimed while the read itself is blind or stale', () => {
  // During a blind episode the guards are SUPPOSED to be held. Reporting that
  // as "not running" would bury the real cause under a symptom.
  const blind = build(env({
    oversizeWatch: { blindReads: 5 },
    perTradeStopWatch: { lastEvalAt: Date.now() - 600000 },
  }));
  assert.strictEqual(blind.perTradeStopStatus().notRunning, false);
  assert.strictEqual(blind.perTradeStopStatus().mode, 'blind');

  const stale = build(env({
    oversizeWatch: { lastReadAt: Date.now() - 600000 },
    perTradeStopWatch: { lastEvalAt: Date.now() - 600000 },
  }));
  assert.strictEqual(stale.perTradeStopStatus().notRunning, false);
  assert.strictEqual(stale.perTradeStopStatus().mode, 'stale');
});

// ── 3. position protection ────────────────────────────────────────────────

test('position protection: on with a band reports ALARM-ONLY and names the band', () => {
  withLiveOrders(true, () => {
    const st = build(env()).positionProtectionStatus();
    assert.strictEqual(st.mode, 'alarm-only');
    assert.strictEqual(st.bandStopUsd, 200);
    assert.strictEqual(st.bandTargetUsd, 600);
  });
  withLiveOrders(false, () => {
    assert.strictEqual(build(env()).positionProtectionStatus().mode, 'alarm-only');
  });
});

test('position protection: disabled for this stage is OFF', () => {
  const g = build(env({ autoProtection: { enabled: false } }));
  assert.strictEqual(g.positionProtectionStatus().mode, 'off');
});

test('position protection: reports the ENFORCED levels, not the band, when order-matched', () => {
  // A machine-placed trade is protected at its PLAN's numbers. A chip quoting
  // the band over an order-matched position would name a level this trade is
  // never going to close at.
  const g = build(env({
    positionProtectionWatch: {
      size: 2, symbol: 'MNQZ6', unrealised: -50, pnlReadable: true,
      levels: { stopLossUsd: 140, takeProfitUsd: 280 }, levelSource: 'order',
    },
  }));
  const st = g.positionProtectionStatus();
  assert.strictEqual(st.levelSource, 'order');
  assert.deepStrictEqual(st.levels, { stopLossUsd: 140, takeProfitUsd: 280 });
  assert.strictEqual(st.bandStopUsd, 200, 'the band is still reported, but separately');
});

test('position protection: three failed closes is a CLOSE-FAILED alarm', () => {
  const g = build(env({
    positionProtectionWatch: { size: 4, symbol: 'MNQZ6', unrealised: -260, pnlReadable: true },
    positionProtectionState: { closeFailures: 3 },
  }));
  const st = g.positionProtectionStatus();
  assert.strictEqual(st.mode, 'close-failed');
  assert.strictEqual(st.closeFailures, 3);
});

test('position protection: P&L unreadable over an open position is blind-pnl', () => {
  const g = build(env({
    positionProtectionWatch: { size: 8, symbol: 'MNQZ6', unrealised: null, pnlReadable: false },
  }));
  assert.strictEqual(g.positionProtectionStatus().mode, 'blind-pnl');
});

// ── 4. alarm-only is a real protection ────────────────────────────────────

test('alarm-only is NOT a failure for either guard', () => {
  // It still shouts; it just cannot send the closing order. Painting it red
  // would train him to ignore the colour, which is worse than not having one.
  const g = build(env());
  const liveOk = g.positionReadLiveness();
  assert.strictEqual(g.guardMode({ armed: true, live: liveOk, canAct: false }), 'alarm-only');
  assert.strictEqual(g.guardMode({ armed: true, live: liveOk, canAct: true }), 'armed');
});

// ── 5. the surface is actually wired ──────────────────────────────────────

test('both statuses are broadcast on the heartbeat, not only on an alarm', () => {
  // Their own broadcasts fired ONLY on an alarm, so "working normally" and
  // "not running at all" produced identical silence for both guards.
  assert.match(SRC, /function broadcastPositionGuardStatus\(\)/);
  assert.match(heartbeatBody(), /broadcastPositionGuardStatus\(\)/,
    'the heartbeat must push both sibling guards, or the chips can go stale silently');
});

test('the client can also ask for the status on demand', () => {
  assert.match(SRC, /case 'position-guards-status':/);
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ws-client.js'), 'utf8');
  assert.match(ws, /case 'position-guards-status':/, 'the client must dispatch it');
  assert.match(ws, /getPositionGuards:/);
  assert.match(ws, /onPositionGuards:/);
});

test('entering a non-protecting mode is logged loudly, so it always leaves a trace', () => {
  assert.match(SRC, /const SILENT_GUARD_MODES = new Set\(/);
  for (const m of ['blind', 'stale', 'not-running', 'blind-pnl', 'close-failed']) {
    assert.match(SRC, new RegExp("SILENT_GUARD_MODES[\\s\\S]{0,240}'" + m + "'"),
      m + ' is a mode in which the guard protects nothing — it must be logged');
  }
});

// ── 6. the chips themselves ───────────────────────────────────────────────

const CHIPS = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'position-guard-chips.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');

test('both chips exist in the titlebar and are always rendered', () => {
  assert.match(HTML, /id="ptstop-chip"/);
  assert.match(HTML, /id="protect-chip"/);
  assert.ok(!/id="ptstop-chip"[^>]*style="[^"]*display:\s*none/.test(HTML),
    'never hidden — "no chip" and "guard off" must not look the same');
  assert.ok(!/id="protect-chip"[^>]*style="[^"]*display:\s*none/.test(HTML));
  assert.match(HTML, /<script src="position-guard-chips\.js"><\/script>/);
});

test('the chips age their own information, like the size guard', () => {
  assert.match(CHIPS, /guardStatusAt/, 'they must know WHEN the status arrived');
  assert.match(CHIPS, /sinceBroadcast/);
  assert.match(CHIPS, /setInterval\(renderAll, 2000\)/,
    'a chip that only renders on an incoming message cannot report messages stopping');
  assert.match(CHIPS, /goneQuiet \|\| readExpired/,
    'and must refuse green when the status in hand is too old to vouch for anything');
});

test('a missing status reads unknown, never armed', () => {
  assert.match(CHIPS, /': unknown'/);
  assert.match(CHIPS, /will[\s\S]{0,60}not claim a protection it cannot confirm/);
});

test('the chips use the SERVER staleness budget, not one of their own', () => {
  assert.match(CHIPS, /live\.staleAfterMs/,
    'one number across the chips, the size guard and the Protocols tab');
});

test('every non-protecting chip state is styled red, and alarm-only is not', () => {
  for (const cls of ['pg-blind', 'pg-stale', 'pg-fault']) {
    assert.match(CSS, new RegExp('#ptstop-chip\\.' + cls), cls + ' must be styled');
  }
  assert.match(CSS, /#ptstop-chip\.pg-blind[\s\S]{0,400}var\(--red\)/);
  assert.match(CSS, /#ptstop-chip\.pg-alarm-only[\s\S]{0,120}var\(--amber\)/,
    'alarm-only still shouts — amber, never red');
  assert.match(CSS, /#ptstop-chip\.pg-armed[\s\S]{0,120}var\(--green\)/);
});

// ── DOES ANYTHING ACT ON THESE CHECKS? (2026-09-30) ────────────────────────
// Adding a check is not adding a protection. Two things had to be true before
// the sibling checks were worth anything:
//
//   1. Protocol 2 had to RUN when a guard goes quiet. It runs at startup and on
//      a TradingView reconnect and NOWHERE ELSE — so on 2026-09-30, a
//      mid-session failure with no reconnect, it never ran once. The new checks
//      would have caught precisely nothing.
//   2. The finding had to reach a surface he READS. A guard going quiet reached
//      the console (a window not open during a session) and Telegram, and never
//      the chat pane — which is also the archived one, so after the fact the
//      moment a protection stopped could only be inferred from a missing log
//      line.
test('a guard going quiet reaches the CHAT pane, not just the console', () => {
  assert.match(SRC, /type: 'guard-unprotected'/,
    'entering a non-protecting mode must broadcast, not only log');
  assert.match(SRC, /IS NOT PROTECTING YOU/,
    'and it must say so in those terms — "mode: stale" is not a sentence he can act on');
  const WS = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ws-client.js'), 'utf8');
  assert.match(WS, /case 'guard-unprotected':/, 'the client must dispatch it');
  // Routed through the protection-event group, which renders into chat via
  // addSystemMessage and is therefore captured by the chat archive's
  // MutationObserver on #messages.
  const i = WS.indexOf("case 'guard-unprotected':");
  const after = WS.slice(i, i + 1200);
  assert.match(after, /renderProtectionEvent/,
    'it must land in chat (and so in the chat archive), not in a toast');
});

test('recovery is announced too, so a red line is never left standing', () => {
  assert.match(SRC, /is protecting you again/,
    'a guard that recovers must say so, or the last thing he read stays wrong');
});

test('all three guards use the same chat surface for going quiet', () => {
  const hits = SRC.match(/type: 'guard-unprotected'/g) || [];
  assert.ok(hits.length >= 3,
    'the oversize guard and both siblings must all announce it the same way — '
    + 'one of three protections having a different surface is how 2026-09-30 hid');
});

test('Protocol 2 is triggered when a guard turns out not to be running', () => {
  // This is what makes the sibling checks live rather than startup-only.
  const body = heartbeatBody();
  assert.match(body, /scheduleFeedIntegrityProtocol\(/,
    'the heartbeat must be able to trigger the protocol — it is the only thing '
    + 'that observes a mid-session guard failure');
});

test('the protocol is NOT triggered on blind or stale, on purpose', () => {
  // gatherFeedObservations() reads four timeframes of bars over CDP. During a
  // blind episode the broker panel is already being repaired by the oversize
  // guard's own auto-repair, and piling a bar sweep on top contends for the very
  // locks whose starvation causes these faults.
  const body = heartbeatBody();
  assert.match(body, /if \(st\.mode === 'not-running' \|\| st\.mode === 'close-failed'\) \{\s*\n\s*try \{ scheduleFeedIntegrityProtocol/,
    'only the two code faults the panel repair cannot address may trigger it');
  assert.ok(!/SILENT_GUARD_MODES\.has\(st\.mode\)\)\s*\{[\s\S]{0,200}scheduleFeedIntegrityProtocol/.test(body),
    'it must not fire for every silent mode — blind and stale have a cheaper, targeted repair');
});

test('the trigger fires once per episode, not every 5s tick', () => {
  const body = heartbeatBody();
  // The mode latch is what bounds it: nothing inside the transition block runs
  // while the mode is unchanged.
  assert.match(body, /if \(prev === st\.mode\) continue;/);
  assert.match(body, /lastSiblingMode\[st\.guard\] = st\.mode;/);
  assert.match(body, /if \(prev === undefined\) continue;/,
    'and the first observation is not a change — no alarm on a cold boot');
});
