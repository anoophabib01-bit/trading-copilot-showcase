'use strict';
// ── IN TRADE must have a real stop, or it has nothing ───────────────────────
//
// J2 of JEV_GAP_PLAN.md (2026-10-02).
//
// THE NUMBER THIS FILE EXISTS FOR: an R was computable on **11 of 280** live
// in-trade reads — 3.9% — across 2026-09-22 → 2026-10-01
// (DATA/typesafe/calls.jsonl). Without an R, in-trade.js cannot reach
// WEAKENING-by-give-back, BROKEN-at--0.5R or the R time stop, which are the three
// states the whole feature exists to produce. 51% of reads sat in WATCHING and
// 120 of them said "no stop on the order and no unrealized P&L readable yet":
// neither the R path nor the dollar fallback had anything to read.
//
// WHY. inTradeContext() takes stop/target from lastOrderLevels, which only
// handleTradeConfirm ever sets — and Anoop places his orders by hand. The
// broker-side recovery that should have covered that had three defects, each
// sufficient on its own:
//
//   1. brokerLevelsChecked = true was assigned BEFORE the await, so one early
//      null disabled R maths for the life of the position. A bracket submitted a
//      second after the fill — the normal case — was never seen.
//   2. It was the ONLY one of 102 mcpBridge.callTool sites reading a broker panel
//      outside a lock, racing the 5s positions watch over the single CDP
//      connection.
//   3. It never re-read, so a stop moved to break-even left the thesis holding
//      the original risk and reporting an R that drifted from the truth.
//
// None of that is visible to the rest of the suite: the module's own unit tests
// pass against synthetic theses that HAVE levels, the server boots, and the only
// symptom is a true-but-useless sentence in chat. So these assertions read the
// wiring, which is the only place the defect lived.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
/** server.js with comment-only lines dropped — this file's own prose quotes the
 *  defects it fixed, and a test that reads prose as code fails on its own fix. */
const CODE = SERVER.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

function fn(name) {
  const i = CODE.indexOf('function ' + name + '(');
  assert.ok(i > 0, 'server.js must define ' + name + '()');
  return CODE.slice(i, i + 4000);
}

test('the broker bracket read goes through a lock, and the RIGHT one', () => {
  const body = fn('inTradeBrokerLevels');
  assert.match(body, /withBrokerLock\(/,
    'the orders-panel read must be serialised — it was the only unlocked broker-panel '
    + 'read in the file, and it raced the positions watch over the one CDP connection');
  // withBrokerLock, not withChartLock. The locks were split so broker-panel reads
  // serialise against each other (order placement, the account poll, the position
  // read) WITHOUT queueing behind PO3's timeframe switches. Using the chart lock
  // here would reintroduce exactly the contention the split removed.
  assert.ok(!/withChartLock/.test(body),
    'this is a broker-panel read: withBrokerLock, never withChartLock');
  // And it must not take the fast lane. That exists for the position read the
  // oversize guard acts on; an advisory lookup jumping ahead of it would delay the
  // read that can stop a size breach.
  assert.ok(!/priority:\s*'high'/.test(body),
    'an advisory bracket lookup must never use the high-priority lane');
});

test('no unlocked trading_* panel read is left in the in-trade path', () => {
  // The general form of the defect, so a future addition cannot repeat it.
  const i = CODE.indexOf('function inTradeTicker(');
  const j = CODE.indexOf('function inTradeLeave(');
  assert.ok(i > 0 && j > i, 'the in-trade block must be locatable');
  const region = CODE.slice(i, j);
  const calls = region.match(/mcpBridge\.callTool\('trading_[a-z_]+'/g) || [];
  assert.ok(calls.length >= 1, 'expected at least the orders read in this region');
  for (const m of region.split('\n')) {
    if (!/mcpBridge\.callTool\('trading_/.test(m)) continue;
    // Each such call must sit inside a withBrokerLock callback. The callback is
    // opened on the same line or the line above, so check a small window.
    const k = region.indexOf(m);
    const window = region.slice(Math.max(0, k - 200), k + m.length);
    assert.match(window, /withBrokerLock\(/,
      'an unlocked broker-panel read in the in-trade path: ' + m.trim().slice(0, 80));
  }
});

test('recovery is a schedule, and the flag is never set before the read resolves', () => {
  assert.match(CODE, /const LEVELS_BACKOFF_MS = \[/, 'the retry schedule must exist');
  const body = fn('inTradeRecoverLevels');

  // The defect in one line: the old code set the flag before awaiting. It must now
  // be set only inside the promise handler, never in the scheduling half.
  const splitAt = body.indexOf('.then(');
  assert.ok(splitAt > 0, 'the recovery must resolve asynchronously');
  const beforeAwait = body.slice(0, splitAt);
  assert.ok(!/inTradeState\.brokerLevelsChecked\s*=\s*true/.test(beforeAwait),
    'brokerLevelsChecked must NOT be set before the read resolves — that is the bug '
    + 'that made one early null permanent and left R maths dead for 96% of reads');
  const afterAwait = body.slice(splitAt);
  assert.match(afterAwait, /inTradeState\.brokerLevelsChecked\s*=\s*true/,
    'it must be set only inside the resolution handler');

  // The finding must be announced ONCE. A feature that goes silent is
  // indistinguishable from one that is working — how this hid for ten days — and
  // one that repeats itself every 60s for a three-hour position is just as
  // useless. So the flag now means "already reported", not "stop asking".
  assert.match(afterAwait, /no bracket on/, 'the finding must be logged, not silent');
  assert.match(afterAwait, /!inTradeState\.brokerLevelsChecked/,
    'the announcement must be once-only');
});

test('the search continues past the opening burst — measured, not assumed', () => {
  // CORRECTED 2026-10-02, the same day J2 landed, by reading the history back.
  // The first implementation gave up after the 120s burst on the reasoning that a
  // bracket absent by then does not exist. Across 30 real positions
  // (DATA/typesafe/calls.jsonl, grouped on metrics.heldMs resets) an R first
  // existed at 5s, 5s, 260s, 360s and 3077s — THREE of five after the burst would
  // have closed, one 51 minutes in. Seven more positions ran past 120s and never
  // got an R, one of them open 177 minutes across 92 reads.
  //
  // Anoop manages positions by hand, so a protective stop can appear at any point
  // in a trade. Stopping at two minutes reproduced most of the bug.
  const body = fn('inTradeRecoverLevels');
  assert.ok(!/levelsNextAtMs = Infinity/.test(body),
    'the burst must not disable further attempts — three of five real brackets '
    + 'appeared after it, so Infinity here recreates the original defect');
  // Past the burst it falls through to the slow cadence rather than returning.
  assert.match(body, /inTradeState\.levelsAttempts < LEVELS_BACKOFF_MS\.length/,
    'the burst and the steady state must be distinguishable');
  assert.match(body, /inTradeState\.levelsNextAtMs = now \+ LEVELS_RECHECK_MS/,
    'after the burst it must keep looking on the re-check cadence');
});

test('the opening burst backs off rather than polling', () => {
  const m = CODE.match(/const LEVELS_BACKOFF_MS = \[([^\]]+)\]/);
  assert.ok(m, 'the backoff schedule must be a literal list');
  const steps = m[1].split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n));
  assert.ok(steps.length >= 3, 'at least three attempts, or an early null still wins');
  // Strictly increasing: a flat retry is a poll, and this shares the one CDP
  // connection with every monitor in the app.
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i] > steps[i - 1], 'the backoff must increase, not poll: ' + steps.join(','));
  }
  // The burst covers the common case — a bracket submitted with the order. It is
  // deliberately NOT the whole search: see the test above for why it continues on
  // the slow cadence afterwards.
  const total = steps[steps.length - 1];
  assert.ok(total >= 60000 && total <= 300000,
    'the burst should span roughly the first couple of minutes; got ' + total + 'ms');
  // And the steady-state cadence must be slow enough not to crowd the one CDP
  // connection every monitor shares.
  const m2 = CODE.match(/const LEVELS_RECHECK_MS = (\d+)/);
  assert.ok(m2, 'the steady-state cadence must be a literal');
  assert.ok(Number(m2[1]) >= 30000,
    'a bracket re-read faster than 30s would crowd the broker lock for hours on a long position');
});

test('a moved stop is re-read, and the peak is reset when the risk changes', () => {
  assert.match(CODE, /const LEVELS_RECHECK_MS = /, 'a re-read cadence must exist');
  const body = fn('inTradeRecoverLevels');
  assert.match(body, /prevStop !== enriched\.stop/, 'it must detect a changed stop');
  assert.match(body, /inTradeState\.stopMovedAtMs = Date\.now\(\)/, 'and record when');

  // THE SUBTLE ONE. R is denominated in units of risk. When the stop moves, the
  // unit changes — so a peak recorded under the old stop and a current R under
  // the new one are different quantities, and a give-back computed across them is
  // a fabricated number. Resetting under-reports; keeping it invents.
  assert.match(body, /inTradeState\.peakR = null/,
    'peak R must be reset when the risk changes, or give-back mixes two units');
});

test('invalidated is wired to a level that actually exists', () => {
  // The plan said to wire this from armedSetup.invalidation. That field DOES NOT
  // EXIST on armedSetup — jevBatteryContext read it too and has therefore always
  // sent null. armedSetup.stop is the real one, written by playbook-spec's
  // planEntry() when the setup was armed.
  assert.ok(!/armedSetup\.invalidation/.test(CODE),
    'armedSetup has no `invalidation` field — reading it sends null forever');
  assert.match(CODE, /invalidation:\s*Number\.isFinite\(Number\(armedSetup\.stop\)\)/,
    "the battery's setup.invalidation must read armedSetup.stop");

  const body = fn('inTradeInvalidated');
  // A false BROKEN on an open trade is worse than no BROKEN at all, so all four
  // guards are asserted individually.
  assert.match(body, /thesis\.hasLevels === true\) return false/,
    'a verified broker stop takes precedence — evaluate() reaches STOP on it');
  assert.match(body, /expiresAt/, 'an expired armed setup must not invalidate anything');
  assert.match(body, /wantLong|wantShort/, 'the setup direction must match the trade side');
  assert.match(body, /positionProtection\.sameInstrument/,
    'an MGC setup must never be able to invalidate an MNQ trade — and it must use the '
    + 'SAME family resolver inTradePrice() uses, not a second rule that could disagree');
});

test('both dead live inputs are now supplied', () => {
  // in-trade.js has declared these since it was written and nothing ever set them,
  // so its BROKEN-on-invalidation branch was dead code and psychology()'s
  // "protective level moved" row could never fire.
  const tick = fn('inTradeTick');
  assert.match(tick, /invalidated: inTradeInvalidated\(/, 'the tick must supply invalidated');
  assert.match(tick, /stopMoved: inTradeState\.stopMovedAtMs != null/, 'and stopMoved');

  const mod = require('../in-trade.js');
  // Prove the branch is actually reachable now, through the module's real logic
  // rather than by reading the wiring: a thesis with no levels plus invalidated.
  const thesis = mod.formThesis({ symbol: 'MNQZ6', side: 'buy', qty: 1, entryPrice: 100 }, {});
  assert.strictEqual(thesis.hasLevels, false, 'no stop supplied, so no levels');
  const out = mod.evaluate({ size: 1, price: 99, heldMs: 1000, invalidated: true }, thesis, mod.DEFAULTS);
  assert.strictEqual(out.state, 'BROKEN',
    'with invalidated supplied, the BROKEN branch must be reachable — it was dead code before J2');
});

test('the ticker is separated from the contract description', () => {
  // Every in-trade ledger row for ten days read
  // "MNQZ6Micro E-mini Nasdaq-100 Index Futures (Dec 2026)". Cosmetic on disk; not
  // cosmetic in the state handed to Jev, where it is the field telling the model
  // which instrument it is reasoning about. It also breaks a raw string compare
  // against the orders table, which is where the bracket lives.
  assert.match(CODE, /function inTradeTicker\(/, 'a normaliser must exist');
  const body = fn('inTradeBrokerLevels');
  assert.match(body, /inTradeTicker\(o\.Symbol\) !== inTradeTicker\(symbol\)/,
    'the orders match must compare tickers, not raw cells');
  assert.ok(!/String\(o\.Symbol \|\| ''\)\.toUpperCase\(\) !== String\(symbol/.test(CODE),
    'the raw-cell compare must be gone');
  assert.match(fn('inTradeEnter'), /inTradeTicker\(e\.symbol\)/,
    'the thesis must carry the clean ticker');
});

test('the retry state is cleared when the position closes', () => {
  // Otherwise the next position inherits the previous one's backoff and its
  // "already resolved" flag, and the recovery silently never runs again.
  const body = fn('inTradeReset');
  for (const f of ['levelsNextAtMs', 'levelsAttempts', 'levelsRecheckAtMs',
    'lastStopSeen', 'stopMovedAtMs', 'brokerLevelsChecked']) {
    assert.match(body, new RegExp('inTradeState\\.' + f + ' = '), 'inTradeReset must clear ' + f);
  }
});

test('the backoff constants are declared above their first use', () => {
  // The 2026-10-01 lesson, in this exact file: a top-level const read before its
  // declaration throws during Module._compile, the crash guard swallows it, and
  // the process stays alive with NO http listener while `node --check` and the
  // whole suite pass. Only booting caught it. inTradeEnter() reads [0].
  const decl = CODE.indexOf('const LEVELS_BACKOFF_MS = [');
  const use = CODE.indexOf('LEVELS_BACKOFF_MS[0]');
  assert.ok(decl > 0 && use > 0, 'both the declaration and the use must exist');
  assert.ok(decl < use,
    'LEVELS_BACKOFF_MS must be declared before inTradeEnter() reads it — the load-order '
    + 'bug class that left this server with no listener on 2026-10-01');
});

test('the recovery never awaits on the positions watch', () => {
  // The watch feeds the oversize guard. An advisory bracket lookup that blocked it
  // would make a cost-free feature expensive in the one way that matters.
  const tick = fn('inTradeTick');
  assert.match(tick, /\n\s*inTradeRecoverLevels\(\);/,
    'the tick must call the recovery fire-and-forget, never with await');
  assert.ok(!/await inTradeRecoverLevels\(/.test(CODE),
    'awaiting the recovery would stall the 5s position watch behind a panel read');
});
