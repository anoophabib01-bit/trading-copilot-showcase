'use strict';
// ── the loss-shape read, and the budget that can kill it ────────────────────
//
// J3 of JEV_GAP_PLAN.md (2026-10-02). Anoop: "The IN TRADE should guide me if i am
// in a good or bad trade so that it can help me decrease losses… it should have
// access to all details in the app."
//
// WHAT THIS PHASE ACTUALLY FIXED. The good/bad judge already existed —
// trade_grade, built 2026-09-23 for the same request — and it was blind,
// uncalibrated and buried. Measured over 267 live grades: 137 (51%) were produced
// from a state with no price, no R and no unrealized P&L; an R was available on 9
// (3.4%); and the 0-3 scale was used from 0.08 to 1.86, mean 1.11, with "Weak
// trade" 60% of the time. It never once said "Excellent".
//
// THE RESHAPE. Jev cannot forecast a trade — its confidence is not calibration and
// TYPESAFE_SPEC.md forbids quoting it as a chance. But prediction is not what
// reduces losses: every loss in his record has a NAMED SHAPE, and
// failure-chain.js already prices them (escalation-after-a-loss owned -$1,779 of
// the -$2,296 day on 2026-09-03, 77%). So the question became "is this one of the
// shapes that has already cost you money, and how much" — recognition against his
// own ledger, which needs no probability to be said out loud.
//
// THE DANGEROUS PART, and the reason the size test below is the most important
// assertion in this file: typesafe-client.buildRequest() TRUNCATES a string state
// that exceeds maxStateChars but REFUSES an object one outright. This state is an
// object. So one field too many does not clip the state — it kills the whole read,
// and IN TRADE fails open to no answer at all, silently. J3 adds a history block,
// a session block and three day fields, which is exactly the change that trips it.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const I = require('../in-trade.js');
const client = require('../typesafe-client.js');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const PANEL = fs.readFileSync(path.join(APP, 'renderer', 'in-trade-panel.js'), 'utf8');
const ON = Object.assign({}, I.DEFAULTS, { enabled: true, useJev: true });

const thesis = () => I.formThesis(
  { symbol: 'MNQZ6', side: 'buy', qty: 4, entryPrice: 20000 },
  { stop: 19950, target: 20100, sizeCap: 4, dayPnlUsd: -520, tradesToday: 3, lastExitAgoMin: 2 }
);

test('the shape vocabulary is named, and "none" is one of the answers', () => {
  assert.ok(I.LOSS_SHAPES, 'in-trade must export the shape vocabulary');
  const ids = Object.keys(I.LOSS_SHAPES);
  for (const want of ['oversize', 'size-up-into-loss', 'revenge', 'counter-bias',
    'out-of-window', 'no-stop', 'giveback', 'none']) {
    assert.ok(ids.includes(want), 'the vocabulary must include ' + want);
  }
  // 'none' is first-class and must stay so. A losing trade with a clean shape is a
  // DISCIPLINED LOSS; filing it as a failure is how an app teaches someone that
  // following the rules does not pay — the same rule pattern-memory.js applies.
  assert.match(I.LOSS_SHAPES.none, /clean/i, '"none" must describe a clean shape, not an absence of answer');
});

test('the shape question is asked, offers every shape, and forbids guessing from a red day', () => {
  const q = I.buildQuestions(thesis(), { price: 19990, size: 4, openPnl: -200 }, ON).questions;
  assert.ok(q.loss_shape, 'the shape question must be asked when the state is gradeable');
  assert.strictEqual(q.loss_shape.type, 'choice');
  assert.deepStrictEqual(Object.keys(q.loss_shape.criteria).sort(), Object.keys(I.LOSS_SHAPES).sort());
  // The two instructions that keep it honest, both learned from THE LOOP's first
  // live run: do not reach for a shape because the day is red, and do not let the
  // historical cost of a shape become a reason to pick it.
  assert.match(q.loss_shape.instructions, /not choose a shape because the day is red/i);
  assert.match(q.loss_shape.instructions, /never a reason to prefer that shape/i);
  assert.match(q.loss_shape.instructions, /DISCIPLINED LOSS/);
});

test('neither the shape nor the grade is asked of an empty state', () => {
  // 137 of 267 live grades came from exactly this state. The refusal is named, so
  // the ledger records "never askable" rather than a low score.
  const out = I.buildQuestions(thesis(), {}, ON);
  assert.ok(!out.questions.trade_grade, 'no grade without a price or a P&L');
  assert.ok(!out.questions.loss_shape, 'no shape without a price or a P&L');
  for (const id of ['trade_grade', 'loss_shape']) {
    assert.ok(out.skipped.some((x) => x.id === id), id + ' must be recorded as skipped, by name');
  }
});

test('bias agreement is computed, not left for the model to derive', () => {
  // counter-bias is a named shape, and making a classifier first infer
  // "BULLISH vs short" from two separate fields is asking it to do arithmetic.
  assert.strictEqual(I.biasAgreement('long', 'BULLISH'), true);
  assert.strictEqual(I.biasAgreement('short', 'BULLISH'), false);
  assert.strictEqual(I.biasAgreement('short', 'BEARISH'), true);
  // ABSENT IS NOT DISAGREEMENT. "we never read a bias" and "the trade fights the
  // bias" are different facts; collapsing them would invent a shape from a missing
  // field, which is the accusation-not-evidence failure pattern-memory guards
  // against.
  assert.strictEqual(I.biasAgreement('long', null), null, 'no bias must be null, never false');
  assert.strictEqual(I.biasAgreement('long', ''), null);
  assert.strictEqual(I.biasAgreement(null, 'BULLISH'), null, 'an unknown side must be null');
  assert.strictEqual(I.biasAgreement('long', 'mixed bullish bearish'), null, 'contradictory text is unknown');
});

test('the state carries what each shape needs to be answered at all', () => {
  const st = I.buildState(thesis(), { price: 19990, size: 6, openPnl: -200, heldMs: 600000, peakR: 0.4 }, ON, {
    chart: { bias_1h: 'BEARISH' },
    session: { name: 'NY', inWindow: true, minutesToClose: 45 },
    sizePrevTrade: 1,
    history: { oversize: { days: 18, cost_usd: -5516, trend: 'worsening' } },
  });
  // size_now, not the opening qty: position.qty does not move when he scales in,
  // so without this the oversize and size-up shapes were unanswerable from the
  // state — the two most expensive shapes in his record.
  assert.strictEqual(st.day.size_now, 6, 'the LIVE size must be in the state');
  assert.strictEqual(st.day.size_cap, 4);
  assert.strictEqual(st.day.size_prev_trade, 1, 'the previous size distinguishes "4 lots as always" from "4 after a 1-lot loss"');
  assert.strictEqual(st.position.agrees_with_1h_bias, false, 'a long against a bearish bias');
  assert.strictEqual(st.session.minutes_to_close, 45);
  assert.strictEqual(st.history.oversize.cost_usd, -5516);
  assert.strictEqual(st.trade.has_recorded_stop, true);
});

test('a shape with no history is ABSENT from the state, never a zero', () => {
  // A zero would read to the model, and to him, as "this has never hurt you" when
  // it means "this was never measured".
  const st = I.buildState(thesis(), { price: 19990, size: 4 }, ON, {});
  assert.ok(!('history' in st), 'no history gathered means no history key at all');
  assert.ok(!('session' in st), 'same for the session block');
  assert.ok(!('size_prev_trade' in st.day), 'and for the previous size');
});

test('THE BUDGET: an oversized OBJECT state is refused outright, so it must never happen', () => {
  // The most important assertion in this file. buildRequest truncates a STRING
  // state and refuses an OBJECT one — this state is an object, so exceeding the
  // budget does not clip it, it kills the read entirely and silently.
  //
  // Built here at maximum plausible size: every context source populated, a long
  // written plan, full pattern-memory prose, 12 bars, and a history entry for
  // every single shape.
  const fullHistory = {};
  for (const k of Object.keys(I.LOSS_SHAPES)) {
    fullHistory[k] = { days: 19, cost_usd: -9999.99, trend: 'worsening', last_seen: '2026-10-02', of_days_traded: 19 };
  }
  const t = I.formThesis(
    { symbol: 'MNQZ6', side: 'buy', qty: 4, entryPrice: 20000 },
    {
      stop: 19950, target: 20100, sizeCap: 4, dayPnlUsd: -520, tradesToday: 3,
      lastExitAgoMin: 2, dayStopUsd: 1000,
      writtenPlan: 'E'.repeat(4000),      // far longer than he would ever write
    }
  );
  const live = {
    price: 19990, size: 6, openPnl: -200, heldMs: 600000, peakR: 0.9,
    bars: Array.from({ length: 12 }, (_, i) => ({ o: 20000 + i, h: 20010 + i, l: 19990 + i, c: 20005 + i })),
  };
  const st = I.buildState(t, live, ON, {
    chart: { bias_1h: 'BEARISH', po3_phase: 'DISTRIBUTION' },
    patterns: 'P'.repeat(4000),
    session: { name: 'NEW YORK OPEN', inWindow: true, minutesToClose: 45 },
    sizePrevTrade: 1,
    history: fullHistory,
  });

  const chars = JSON.stringify(st).length;
  assert.ok(chars <= ON.maxStateChars,
    'the state is ' + chars + ' chars against a budget of ' + ON.maxStateChars
    + '. An object state over the budget is REFUSED by buildRequest, not truncated, '
    + 'so every in-trade read would silently return no answer.');

  // And prove it survives the real request builder rather than only our own maths.
  const req = client.buildRequest(st, { loss_shape: { type: 'choice', criteria: I.LOSS_SHAPES } },
    { maxStateChars: ON.maxStateChars, model: 'jev-1.13' });
  assert.ok(!req.error, 'buildRequest refused the state: ' + req.error);

  // Shedding must never cost the position or the day — those are what the
  // questions are about. History and prose go first.
  assert.ok(st.position && st.position.entry != null, 'the position must survive shedding');
  assert.ok(st.day && st.day.size_now != null, 'the day must survive shedding');
});

test('shedding is ordered and re-measured, not fired once and hoped', () => {
  const src = fs.readFileSync(path.join(APP, 'in-trade.js'), 'utf8');
  const i = src.indexOf('function buildState(');
  const body = src.slice(i, src.indexOf('\nfunction shapeResult(', i));
  // The old version shed once and never re-measured, so it could shed and still be
  // over budget — which refuses the whole read.
  const checks = (body.match(/size\(\) > budget/g) || []).length;
  assert.ok(checks >= 4, 'each shedding step must re-measure; found ' + checks + ' checks');
});

test('the server gathers the shape context, and each block fails independently', () => {
  assert.match(SERVER, /function inTradeShapeContext\(/, 'the gatherer must exist');
  const i = SERVER.indexOf('function inTradeShapeContext(');
  const body = SERVER.slice(i, i + 4200);
  assert.match(body, /sessionWindowsIST/, 'the session window must be read');
  assert.match(body, /patternMemory\.recurrence\(/, 'the cost per shape must come from the real ledger');
  assert.match(body, /patternMemory\.isMistake\(kind\)/, 'positives are not shapes to warn about');
  // Three independent try/catch blocks: this runs behind a live position, and one
  // unreadable module must cost context rather than the whole read.
  assert.ok((body.match(/try \{/g) || []).length >= 3,
    'each context block must fail on its own');
});

test('the server stops paying Jev to read an empty state', () => {
  // 120 of 280 live reads said "no stop on the order and no unrealized P&L
  // readable yet" and still bought a call. The module knew — it wrote that reason
  // AFTER paying.
  assert.match(SERVER, /const worthAsking = live\.price != null \|\| live\.openPnl != null;/,
    'the tick must decide whether a read is worth paying for');
  assert.match(SERVER, /\(cfg\.useJev && worthAsking\)/, 'and gate the call on it');
  // The broadcast must still fire, or the J1 panel goes blank exactly when he is
  // waiting to see what the app thinks.
  const i = SERVER.indexOf('const worthAsking =');
  const after = SERVER.slice(i, i + 3000);
  assert.match(after, /nothing in this state to read/, 'the skip must say why, in the payload');
  assert.match(after, /inTradeState\.lastBroadcast = spoken/, 'the broadcast still happens');
});

test('the context is gathered ONCE, so the screen and the state cannot disagree', () => {
  // If the panel's cost were re-derived from a second gather, the figure on screen
  // could differ from the record the model was actually shown.
  assert.match(SERVER, /const ctxForJev = /, 'the context must be captured once');
  assert.match(SERVER, /context: ctxForJev,/, 'the read uses it');
  assert.match(SERVER, /inTradeShapeCost\(jev, ctxForJev\)/, 'and so does the cost the panel prints');
  assert.ok(!/context: inTradeExtraContext\(\),/.test(SERVER),
    'the in-trade read must not gather its context inline any more');
});

test('the cost is null rather than zero when the ledger has nothing', () => {
  const i = SERVER.indexOf('function inTradeShapeCost(');
  assert.ok(i > 0, 'the resolver must exist');
  const body = SERVER.slice(i, i + 1400);
  assert.match(body, /id === 'none'\) return null/, 'a clean shape has no cost to report');
  assert.match(body, /h\.cost_usd == null\) return null/, 'an unmeasured shape must be null, never 0');
});

test('the panel renders the shape as the headline, and never as a forecast', () => {
  assert.match(PANEL, /last\.jev\.loss_shape/, 'the panel must read the shape');
  assert.match(PANEL, /last\.shapeCost/, 'and the cost beside it');
  assert.match(PANEL, /has cost you/, 'the sentence that changes behaviour');
  // 'none' must read as reassurance, not a warning.
  assert.match(PANEL, /shape clean/, '"none" must render as clean, not as an empty warning');
  assert.match(PANEL, /a loss taken correctly is still a loss taken correctly/,
    'a disciplined loss must be named as one');
  // And the TYPESAFE_SPEC rule, re-asserted here because this is the surface where
  // a percentage would be most tempting. Comments are stripped first: the panel's
  // own header states the rule in prose ("NO PROBABILITY, EVER"), and a test that
  // reads prose as code fails on the documentation of the thing it is enforcing.
  const code = PANEL.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.ok(!/\.confidence/.test(code), 'no confidence may reach the panel');
  assert.ok(!/probabilit/i.test(code), 'and no probability');
});
