'use strict';
// ── the questions that were asking about fields nothing filled ──────────────
//
// J4 of JEV_GAP_PLAN.md (2026-10-02).
//
// THE CLASS OF BUG. Three places asked Jev, or the fallback ladder, to weigh a
// field that was hardcoded null or false. Nothing failed, nothing logged, and each
// one simply decided with less than it appeared to have:
//
//   1. jevBatteryContext sent `day: day.count ? {...} : null`, so on a day with no
//      trades yet the ENTIRE day block was withheld — and escalation_after_loss,
//      which needs day.trades or day.pnlUsd to be buildable, was therefore NOT
//      ASKED on 100 of 101 battery runs. The battery fires on PO3 phase
//      transitions (93 of those 101) and a phase transition usually precedes the
//      first trade of the day.
//
//      That is not hygiene. failure-chain.js measured escalation-after-a-loss
//      owning -$1,779 of the -$2,296 day on 2026-09-03 — 77% of his worst session.
//      The question about it had never once been asked.
//
//   2. session.minutesToClose was null in both the battery context and the ladder,
//      while session_window_quality's own instructions say "answer NO when the
//      session is closing".
//
//   3. data.barAgeMs and data.quoteAgeMs were null in the ladder, so its HOLD rung
//      — the one that stops the judgment layer trusting a frozen feed — was
//      UNREACHABLE BY CONSTRUCTION.
//
// And one that was NOT a bug, recorded because the plan wrongly listed it:
// risk.halted is a literal false because this app has no trading halt. Wiring it
// to the oversize guard's session switch would make the ladder's most severe rung
// fire for something that is not a halt.
//
// None of this is visible to the rest of the suite: every module's own unit tests
// pass against synthetic inputs that DO carry the fields. Only reading the call
// sites catches it.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const battery = require('../typesafe-battery.js');
const ladder = require('../fallback-ladder.js');
const { ChartBarCache } = require('../chart-bar-cache.js');

function fnBody(name, endMarker) {
  const i = SERVER.indexOf('function ' + name + '(');
  assert.ok(i > 0, 'server.js must define ' + name + '()');
  const j = endMarker ? SERVER.indexOf(endMarker, i) : -1;
  return SERVER.slice(i, j > i ? j : i + 5000);
}

test('a zero-trade day is sent as a fact, not withheld as an absence', () => {
  const body = fnBody('jevBatteryContext');
  assert.ok(!/day: day\.count \? \{/.test(body),
    'the day block must not be withheld when the trade count is zero — that is what '
    + 'stopped escalation_after_loss being asked on 100 of 101 runs');
  assert.match(body, /day: \{[\s\S]{0,400}trades: day\.count/,
    'the day block must be unconditional and carry the real count');
});

test('escalation_after_loss is buildable on a day with no trades yet', () => {
  // The whole point of the change above, proven through the module's real logic
  // rather than by reading the wiring.
  const plan = battery.planQuestions({
    quote: { last: 20000 },
    indicators: { atr14: 12 },
    session: { inWindow: true, minutesToClose: 45 },
    day: { pnlUsd: 0, trades: 0, sizeCap: 4, dayStopUsd: 1000 },
  }, battery.DEFAULTS);

  assert.ok(plan.questions.escalation_after_loss,
    'with trades:0 present, the question must be askable — and it can then answer '
    + '"no, correctly" instead of never being asked');
  assert.ok(!plan.skipped.some((x) => x.id === 'escalation_after_loss'),
    'it must not be recorded as unbuildable');

  // And the converse still holds: a context with NO day block at all is still a
  // genuine absence and must still be refused rather than guessed at.
  const none = battery.planQuestions({
    quote: { last: 20000 }, indicators: { atr14: 12 }, session: { inWindow: true },
  }, battery.DEFAULTS);
  assert.ok(!none.questions.escalation_after_loss, 'no day block at all is still unbuildable');
  assert.ok(none.skipped.some((x) => x.id === 'escalation_after_loss'),
    'and the refusal must be recorded by name');
});

test('trade_closed is a real trigger kind, and the battery accepts it', () => {
  assert.ok(battery.TRIGGERS.includes('trade_closed'),
    'the one moment escalation_after_loss is both answerable and urgent');
  const v = battery.shouldRun({ kind: 'trade_closed' },
    { settings: Object.assign({}, battery.DEFAULTS, { enabled: true }), now: 1000, lastRunAt: null });
  assert.strictEqual(v.run, true, 'it must be accepted, not refused as unknown: ' + v.reason);

  // The cooldown still governs: a close within 300s of the last run is skipped
  // WITH a reason rather than silently, which is the convention every refusal here
  // follows.
  const cd = battery.shouldRun({ kind: 'trade_closed' },
    { settings: Object.assign({}, battery.DEFAULTS, { enabled: true }), now: 100000, lastRunAt: 99000 });
  assert.strictEqual(cd.run, false);
  assert.match(cd.reason, /cooldown/, 'and the skip must name the cooldown');
});

test('the server fires the battery when a position closes', () => {
  const i = SERVER.indexOf("e.kind === 'closed'");
  assert.ok(i > 0, 'the close branch must exist');
  const body = SERVER.slice(i, i + 1200);
  assert.match(body, /jevBatteryRun\('trade_closed'/, 'a realised trade must trigger the battery');
  // Fire-and-forget. The positions watch feeds the oversize guard and must not
  // wait behind an advisory battery call.
  assert.ok(!/await jevBatteryRun\('trade_closed'/.test(SERVER),
    'awaiting it would stall the 5s position watch');
});

test('the bar cache can report an age, including for a STALE entry', () => {
  // The accessor the HOLD rung needs. get() cannot serve this: it returns null for
  // a stale entry, and a stale entry is exactly what the ladder must be told about.
  let now = 1000;
  const c = new ChartBarCache({ now: () => now });
  assert.strictEqual(c.ageOf('MNQ1!', '60'), null, 'no entry must be null, never 0');
  c.set('MNQ1!', '60', 10, [{ c: 1 }]);
  assert.strictEqual(c.ageOf('MNQ1!', '60'), 0);
  now += 4 * 60 * 60 * 1000;                   // four hours: far beyond stale for a 1H bar
  assert.strictEqual(c.ageOf('MNQ1!', '60'), 4 * 60 * 60 * 1000,
    'a stale entry must still report its age — that is the case the HOLD rung exists for');
  assert.strictEqual(c.get('MNQ1!', '60', 10), null, 'while get() still (correctly) refuses it');
});

test('the ladder is given real bar and quote ages, so HOLD is reachable', () => {
  const body = fnBody('jevLadderDecision');
  assert.ok(!/data: \{ barAgeMs: null, quoteAgeMs: null \}/.test(body),
    'hardcoded nulls made the HOLD rung unreachable by construction');
  assert.match(body, /barCache\.ageOf\(/, 'the bar age must come from the cache stamp');
  assert.match(body, /lastKnownOpenPnlAt/, 'the quote age must come from the last readable summary');

  // Prove the rung actually fires on a stale bar, through the real module.
  const cfg = ladder.ladderSettings({ typesafe: { ladder: { enabled: true } } });
  const r = ladder.rungFor({
    jev: { available: null }, data: { barAgeMs: cfg.staleBarMs + 1, quoteAgeMs: null },
    risk: { halted: false, breach: 'none', dayLossUsd: 0, dayStopUsd: 1000 },
    session: { inWindow: true, minutesToClose: 120 }, mode: 'eval',
  }, cfg);
  assert.strictEqual(r.rung, 'HOLD', 'a stale bar must now reach HOLD, got ' + r.rung + ': ' + r.reason);
});

test('minutes-to-close is a real number, in both places that weigh it', () => {
  for (const name of ['jevBatteryContext', 'jevLadderDecision']) {
    const body = fnBody(name);
    assert.ok(!/session: \{ inWindow: currentSessionStartUnix\(\) != null, minutesToClose: null \},/.test(body),
      name + ' still sends a hardcoded null minutesToClose while a question weighs it');
    assert.match(body, /inTradeShapeContext\(\)\.session/,
      name + ' should read the computed window');
  }
  // The gatherer must produce it from the real rules, not a constant.
  const g = fnBody('inTradeShapeContext');
  assert.match(g, /minutesToClose: active\.endMin != null/, 'computed from the window end');
});

test('risk.halted stays false, and the reason is recorded', () => {
  // The plan listed this as a dead input. It is not: there is no trading halt in
  // this app, so false is a true statement. Wiring it to the oversize guard's
  // session switch — the only thing that looks like a kill switch — would make the
  // ladder's most severe rung fire for something that is not a halt.
  const body = fnBody('jevLadderDecision');
  assert.match(body, /halted: false/, 'it must stay false');
  assert.match(body, /NO TRADING HALT/,
    'and say why, so the next reader does not "fix" it into something wrong');
});

test('every battery question still refuses rather than guesses when its data is absent', () => {
  // The rule J4 must not have loosened: a question whose input is genuinely
  // missing is NOT ASKED, and the ledger records that it was never askable rather
  // than recording a low score.
  const plan = battery.planQuestions({}, battery.DEFAULTS);
  assert.deepStrictEqual(Object.keys(plan.questions), ['direction_clarity'],
    'with an empty context only the unconditional question should survive');
  for (const id of ['regime', 'break_quality', 'exhaustion', 'plan_match',
    'escalation_after_loss', 'session_window_quality']) {
    assert.ok(plan.skipped.some((x) => x.id === id), id + ' must be refused by name');
  }
});
