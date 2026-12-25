'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const I = require('../in-trade');

const ON = Object.assign({}, I.DEFAULTS, { enabled: true });
const LONG = I.formThesis({ symbol: 'MNQ', side: 'long', qty: 2, entryPrice: 30200 }, { stop: 30160, target: 30320 });
const SHORT = I.formThesis({ symbol: 'MNQ', side: 'short', qty: 1, entryPrice: 30200 }, { stop: 30240, target: 30120 });

// ── the thesis ─────────────────────────────────────────────────────────────
test('the risk is the distance to the stop, signed by side', () => {
  assert.equal(LONG.risk, 40);
  assert.equal(LONG.hasLevels, true);
  assert.equal(SHORT.risk, 40);
});

test('a stop on the WRONG side of the entry is not a level — no R is invented', () => {
  const bad = I.formThesis({ side: 'long', entryPrice: 30200 }, { stop: 30300 });
  assert.equal(bad.hasLevels, false);
  assert.equal(bad.risk, null);
  assert.equal(I.rMultiple(30250, bad), null);
});

test('no stop at all means no levels and no R', () => {
  const bare = I.formThesis({ side: 'long', qty: 2, entryPrice: 30200 }, {});
  assert.equal(bare.hasLevels, false);
  assert.equal(I.rMultiple(30300, bare), null);
});

test('R is signed: longs gain upward, shorts gain downward', () => {
  assert.equal(I.rMultiple(30240, LONG), 1);
  assert.equal(I.rMultiple(30160, LONG), -1);
  assert.equal(I.rMultiple(30160, SHORT), 1);
  assert.equal(I.rMultiple(30240, SHORT), -1);
});

test('reached() applies the level on the correct side of each direction', () => {
  assert.equal(I.reached(30320, 30320, 'long', 'target'), true);
  assert.equal(I.reached(30319, 30320, 'long', 'target'), false);
  assert.equal(I.reached(30120, 30120, 'short', 'target'), true);
  assert.equal(I.reached(30160, 30160, 'long', 'stop'), true);
  assert.equal(I.reached(30250, 30160, 'long', 'stop'), false);
});

// ── the state machine ──────────────────────────────────────────────────────
test('a closed position reports FLAT, not a stale thesis', () => {
  assert.equal(I.evaluate({ size: 0, price: 30240 }, LONG, ON).state, 'FLAT');
});

test('no price yet is WATCHING, not a guess', () => {
  const s = I.evaluate({ size: 2 }, LONG, ON);
  assert.equal(s.state, 'WATCHING');
  assert.match(s.reason, /no price/);
});

test('the target and the stop are read off the recorded levels', () => {
  assert.equal(I.evaluate({ size: 2, price: 30320 }, LONG, ON).state, 'TARGET');
  assert.equal(I.evaluate({ size: 2, price: 30160 }, LONG, ON).state, 'STOP');
  assert.equal(I.evaluate({ size: 1, price: 30120 }, SHORT, ON).state, 'TARGET');
});

test('a green trade is INTACT', () => {
  const s = I.evaluate({ size: 2, price: 30240, heldMs: 60000, peakR: 1 }, LONG, ON);
  assert.equal(s.state, 'INTACT');
  assert.match(s.reason, /holding/);
});

test('a trade the wrong way past its limit is BROKEN, not merely weak', () => {
  const s = I.evaluate({ size: 2, price: 30170, heldMs: 60000 }, LONG, ON);
  assert.equal(s.state, 'BROKEN');
  assert.match(s.reason, /against the entry/);
});

test('giving back more than the allowance is WEAKENING even while still green', () => {
  // peak +2.0R, now +1.0R — profitable, and still the case worth naming.
  const s = I.evaluate({ size: 2, price: 30240, heldMs: 60000, peakR: 2.0 }, LONG, ON);
  assert.equal(s.state, 'WEAKENING');
  assert.match(s.reason, /given back/);
});

test('a small give-back inside the allowance stays INTACT', () => {
  const s = I.evaluate({ size: 2, price: 30240, heldMs: 60000, peakR: 1.2 }, LONG, ON);
  assert.equal(s.state, 'INTACT');
});

test('a recorded invalidation breaks the thesis regardless of price', () => {
  const s = I.evaluate({ size: 2, price: 30240, heldMs: 60000, invalidated: true }, LONG, ON);
  assert.equal(s.state, 'BROKEN');
  assert.match(s.reason, /rested on/);
});

test('an aged trade that is not working hits the time stop', () => {
  const s = I.evaluate({ size: 2, price: 30200, heldMs: 30 * 60000 }, LONG, ON);
  assert.equal(s.state, 'TIME_STOP');
  assert.match(s.reason, /held 30 min/);
});

test('an aged trade that IS working does not hit the time stop', () => {
  const s = I.evaluate({ size: 2, price: 30240, heldMs: 30 * 60000, peakR: 1 }, LONG, ON);
  assert.equal(s.state, 'INTACT');
});

test('with no recorded stop it reads the broker P&L and SAYS it is doing so', () => {
  const bare = I.formThesis({ side: 'long', qty: 2, entryPrice: 30200 }, {});
  const down = I.evaluate({ size: 2, price: 30180, openPnl: -40, heldMs: 60000 }, bare, ON);
  assert.equal(down.state, 'WEAKENING');
  assert.match(down.reason, /no stop was recorded/);
  assert.equal(down.metrics.r, null, 'no R may be computed without a recorded risk');
  const up = I.evaluate({ size: 2, price: 30220, openPnl: 40, heldMs: 60000 }, bare, ON);
  assert.equal(up.state, 'INTACT');
});

test('with neither a stop nor a P&L it says it does not know', () => {
  const bare = I.formThesis({ side: 'long', qty: 2, entryPrice: 30200 }, {});
  const s = I.evaluate({ size: 2, price: 30200, heldMs: 60000 }, bare, ON);
  assert.equal(s.state, 'WATCHING');
  assert.match(s.reason, /no unrealized P&L readable/);
});

// ── the speak budget ───────────────────────────────────────────────────────
test('it says nothing when nothing changed — the 5s tick must not be a megaphone', () => {
  const v = I.shouldSpeak({ state: 'INTACT' }, { lastState: 'INTACT', spokeCount: 1, lastSpokeAtMs: 0 }, ON, 999999999);
  assert.equal(v.speak, false);
  assert.match(v.reason, /nothing changed/);
});

test('a transition speaks', () => {
  assert.equal(I.shouldSpeak({ state: 'WEAKENING' }, { lastState: 'INTACT', spokeCount: 1, lastSpokeAtMs: 0 }, ON, 999999999).speak, true);
});

test('ordinary transitions respect the spacing', () => {
  const now = 1000000;
  const v = I.shouldSpeak({ state: 'WEAKENING' }, { lastState: 'INTACT', spokeCount: 1, lastSpokeAtMs: now - 5000 }, ON, now);
  assert.equal(v.speak, false);
  assert.match(v.reason, /spacing/);
});

test('a terminal state is not held back by the spacing — it is the point of the watch', () => {
  const now = 1000000;
  for (const st of ['TARGET', 'STOP', 'BROKEN', 'TIME_STOP', 'FLAT']) {
    assert.equal(I.shouldSpeak({ state: st }, { lastState: 'INTACT', spokeCount: 1, lastSpokeAtMs: now - 1000 }, ON, now).speak, true, st);
  }
});

test('the per-trade cap stops it talking forever', () => {
  const v = I.shouldSpeak({ state: 'WEAKENING' }, { lastState: 'INTACT', spokeCount: 4, lastSpokeAtMs: 0 }, ON, 999999999);
  assert.equal(v.speak, false);
  assert.match(v.reason, /used its 4 messages/);
});

// ── psychology: counted, cited, never narrated ─────────────────────────────
test('every psychological marker carries the source it came from', () => {
  const th = I.formThesis({ symbol: 'MNQ', side: 'long', qty: 2, entryPrice: 30200 }, {
    stop: 30160, tradesToday: 3, dayPnlUsd: -180, lastExitAgoMin: 22, sizeCap: 2,
  });
  const markers = I.psychology(th, { size: 2, heldMs: 5 * 60000, peakR: 1.5, price: 30240 }, ON);
  assert.ok(markers.length >= 4);
  for (const m of markers) {
    assert.ok(m.source && String(m.source).length > 3, m.id + ' has no source');
    assert.ok(m.value != null, m.id + ' has no value');
  }
  assert.ok(markers.find((m) => m.id === 'trades_today'));
  assert.ok(markers.find((m) => m.id === 'gap_since_exit'));
});

test('a marker with no source is NOT emitted — an untraceable claim is an accusation', () => {
  const bare = I.formThesis({ side: 'long', qty: 1, entryPrice: 100 }, {});
  const markers = I.psychology(bare, { size: 1, heldMs: 60000 }, ON);
  assert.equal(markers.find((m) => m.id === 'trades_today'), undefined);
  assert.equal(markers.find((m) => m.id === 'size_vs_cap'), undefined);
});

test('moved-stop is only reported when it is actually known to have moved', () => {
  const th = I.formThesis({ side: 'long', qty: 1, entryPrice: 100 }, { stop: 90 });
  assert.equal(I.psychology(th, { size: 1, stopMoved: false }, ON).find((m) => m.id === 'stop_moved'), undefined);
  assert.ok(I.psychology(th, { size: 1, stopMoved: true }, ON).find((m) => m.id === 'stop_moved'));
});

// ── what it asks Jev ───────────────────────────────────────────────────────
test('thesis_status is always asked', () => {
  const q = I.buildQuestions(I.formThesis({ side: 'long' }, {}), {}, ON).questions;
  assert.ok(q.thesis_status);
  assert.equal(q.thesis_status.type, 'choice');
});

test('give_back is only asked when there is an R to give back', () => {
  assert.ok(I.buildQuestions(LONG, {}, ON).questions.give_back);
  const p = I.buildQuestions(I.formThesis({ side: 'long', entryPrice: 100 }, {}), {}, ON);
  assert.equal(p.questions.give_back, undefined);
  assert.match(p.skipped.find((x) => x.id === 'give_back').why, /no stop/);
});

test('escalation_risk and plan_match are asked only when their data exists', () => {
  const bare = I.buildQuestions(I.formThesis({ side: 'long' }, {}), {}, ON);
  assert.equal(bare.questions.escalation_risk, undefined);
  assert.equal(bare.questions.plan_match, undefined);
  const rich = I.buildQuestions(
    I.formThesis({ side: 'long' }, { tradesToday: 3, writtenPlan: 'long above 30200, invalidation 30180' }), {}, ON);
  assert.ok(rich.questions.escalation_risk);
  assert.ok(rich.questions.plan_match);
});

test('a Noul criteria is an object with true/false keys', () => {
  const q = I.buildQuestions(LONG, { size: 2 }, ON).questions;
  for (const id of ['give_back']) {
    assert.equal(typeof q[id].criteria, 'object', id);
    assert.ok('true' in q[id].criteria);
    assert.ok('false' in q[id].criteria);
  }
});

test('the state sent to Jev carries no nulls', () => {
  const bare = I.formThesis({ side: 'long', qty: 1, entryPrice: 100 }, {});
  const st = I.buildState(bare, { price: 101, heldMs: 60000 }, ON);
  assert.ok(!JSON.stringify(st).includes('null'), JSON.stringify(st));
});

// ── trade_grade + the wider context (2026-09-23) ──────────────────────────
test('trade_grade is asked whenever there is something to grade, and it is a score', () => {
  // ── SUPERSEDED 2026-10-02 (J3 of JEV_GAP_PLAN.md) ─────────────────────────
  // This used to assert that trade_grade is asked ALWAYS, with `live` empty. That
  // was true of the code and it was the defect. Measured over 267 live grades,
  // 137 of them — 51% — were produced from a state with no price, no R and no
  // unrealized P&L, while the question's own instructions tell it to judge from
  // position.price_now and trade.r_now. Handed nothing, the model answered in the
  // middle-low every time: the 0-3 scale never once exceeded 1.86, mean 1.11, and
  // "Weak trade" was 60% of all answers. A grader that never uses the top half of
  // its scale is a shrug delivered 267 times.
  //
  // Refusing is strictly more useful than a 0.79, so the contract is now "asked
  // when the state can support it". The old assertion is kept here as a record of
  // what it was, because a future reader will otherwise read the refusal as a
  // regression.
  const thesis = I.formThesis({ side: 'long' }, {});

  // A price is enough to grade from.
  const q = I.buildQuestions(thesis, { price: 101 }, ON).questions;
  assert.ok(q.trade_grade, 'with a price, the grade must be asked');
  assert.equal(q.trade_grade.type, 'score');
  assert.ok(Array.isArray(q.trade_grade.criteria));
  assert.ok(q.trade_grade.criteria.length >= 4, 'the rating needs at least bad/weak/good/excellent');

  // So is an unrealized P&L with no price — the dollar fallback path.
  assert.ok(I.buildQuestions(thesis, { openPnl: -60 }, ON).questions.trade_grade,
    'with a P&L but no price, there is still something to grade');

  // Neither: the grade is refused BY NAME, so the ledger records that it was never
  // askable rather than recording a low score — the same distinction the battery
  // and the router already make for a missing written plan.
  const empty = I.buildQuestions(thesis, {}, ON);
  assert.ok(!empty.questions.trade_grade, 'an empty state must not be graded');
  assert.ok(empty.skipped.some((x) => x.id === 'trade_grade' && /nothing in this state to grade/.test(x.why)),
    'and the refusal must say why, by name');
});

test('buildState carries the chart and loop context when passed, and drops both when not', () => {
  const bare = I.formThesis({ side: 'long', qty: 1, entryPrice: 100 }, {});
  const withCtx = I.buildState(bare, { price: 101, heldMs: 60000 }, ON, {
    chart: { bias_1h: 'BULLISH', po3_phase: 'DISTRIBUTION' },
    patterns: 'PATTERN MEMORY — oversize x3',
  });
  assert.ok(withCtx.chart);
  assert.equal(withCtx.chart.bias_1h, 'BULLISH');
  assert.equal(withCtx.chart.po3_phase, 'DISTRIBUTION');
  assert.match(withCtx.patterns, /oversize/);
  // No context means no chart/patterns keys at all — and still no nulls.
  const noCtx = I.buildState(bare, { price: 101, heldMs: 60000 }, ON);
  assert.ok(!JSON.stringify(noCtx).includes('null'), JSON.stringify(noCtx));
  assert.equal(noCtx.chart, undefined);
  assert.equal(noCtx.patterns, undefined);
});

test('describe renders trade_grade as its label word, not the number', () => {
  const step = { state: 'INTACT', reason: 'thesis holding at 0.5R' };
  const jev = I.shapeResult({ ok: true, answers: {
    trade_grade: { type: 'score', score: 2.1, confidence: 0.9, legend: { 0: 'Bad trade — x', 1: 'Weak trade — y', 2: 'Good trade — z', 3: 'Excellent trade — w' } },
  } }, { trade_grade: {} }, ON);
  const text = I.describe(step, jev, []);
  assert.match(text, /trade grade: Good trade/);
  assert.ok(!/2\.1/.test(text), text);
  assert.ok(!/%/.test(text), text);
});

// ── shaping and narration ──────────────────────────────────────────────────
test('shapeResult turns confidence into a word and drops the numbers', () => {
  const raw = { ok: true, model: 'jev-1.13.0', latencyMs: 700, answers: {
    thesis_status: { type: 'choice', choice: 'intact', confidence: 0.9, probabilities: { intact: 0.9 } },
    plan_match: { type: 'noul', noul: 0.6 },
  } };
  const s = I.shapeResult(raw, { thesis_status: {}, plan_match: {} }, ON);
  assert.equal(s.answers.thesis_status.value, 'intact');
  assert.equal(s.answers.thesis_status.band, 'firm');
  assert.equal(s.answers.thesis_status.confidence, undefined);
  assert.equal(s.answers.thesis_status.probabilities, undefined);
  assert.equal(s.answers.plan_match.band, 'split');
});

test('describe is chat-safe: no percentage can appear', () => {
  const step = { state: 'WEAKENING', reason: 'the trade is -0.3R' };
  const jev = I.shapeResult({ ok: true, answers: { thesis_status: { type: 'choice', choice: 'weakening', confidence: 0.99 } } }, { thesis_status: {} }, ON);
  const text = I.describe(step, jev, [{ label: 'time in trade', value: '6 min', source: 'x' }]);
  assert.match(text, /IN TRADE — weakening/);
  assert.ok(!/%/.test(text), text);
});

test('a failed Jev call still yields a deterministic line', () => {
  const text = I.describe({ state: 'STOP', reason: 'price reached the stop 30160' }, { ok: false, reason: 'HTTP 429' }, []);
  assert.match(text, /stop reached/);
  assert.match(text, /HTTP 429/);
});

test('the entry line says so in as many words when there is no stop', () => {
  const bare = I.formThesis({ symbol: 'MNQ', side: 'short', qty: 1, entryPrice: 30200 }, {});
  const line = I.entryMessage(bare, ON);
  assert.match(line, /NO STOP ON THE ORDER/);
  assert.match(line, /SHORT 1 MNQ/);
});

// ── run() ──────────────────────────────────────────────────────────────────
function fakeClient(over) {
  const o = over || {}; const calls = [];
  return { calls,
    resolveSettings: () => ({}),
    appendLedger: (d, row) => { calls.push({ row }); return true; },
    ask: async (state, questions) => {
      calls.push({ state, questions });
      if (o.fail) return { ok: false, reason: 'HTTP 429' };
      const answers = {};
      for (const id of Object.keys(questions)) {
        answers[id] = questions[id].type === 'noul'
          ? { type: 'noul', noul: 0.7 }
          : { type: 'choice', choice: 'intact', confidence: 0.8 };
      }
      return { ok: true, answers, model: 'jev-1.13.0', latencyMs: 690 };
    } };
}

test('run() does nothing at all while IN TRADE is off', async () => {
  const cl = fakeClient();
  const r = await I.run({ rules: {}, settings: I.DEFAULTS, thesis: LONG, live: { size: 2, price: 30240 }, client: cl });
  assert.equal(r.skipped, true);
  assert.equal(cl.calls.length, 0);
  assert.ok(r.step, 'even a refusal carries the deterministic state');
});

test('run() sends ONE call for the whole in-trade read', async () => {
  const cl = fakeClient();
  const r = await I.run({ settings: ON, thesis: LONG, live: { size: 2, price: 30240, heldMs: 60000 }, client: cl, dataDir: 'D:/tmp' });
  assert.equal(r.ok, true);
  assert.equal(cl.calls.filter((c) => c.questions).length, 1);
  assert.equal(r.step.state, 'INTACT');
  assert.ok(Array.isArray(r.psych));
});

test('run() hands the chart and loop context through to the state Jev reads', async () => {
  const cl = fakeClient();
  await I.run({
    settings: ON, thesis: LONG, live: { size: 2, price: 30240, heldMs: 60000 }, client: cl,
    context: { chart: { bias_1h: 'BULLISH', po3_phase: 'MANIPULATION' }, patterns: 'PATTERN MEMORY — revenge x2' },
  });
  const asked = cl.calls.find((c) => c.state);
  assert.ok(asked, 'run() must have asked Jev');
  assert.ok(asked.state.chart, JSON.stringify(asked.state));
  assert.equal(asked.state.chart.bias_1h, 'BULLISH');
  assert.equal(asked.state.chart.po3_phase, 'MANIPULATION');
  assert.match(asked.state.patterns, /revenge/);
});

test('run() respects the ladder rung before spending', async () => {
  const cl = fakeClient();
  const r = await I.run({ settings: ON, thesis: LONG, live: { size: 2, price: 30240 }, client: cl, ladderRung: 'RULES_ONLY' });
  assert.equal(r.skipped, true);
  assert.equal(cl.calls.length, 0);
  assert.match(r.reason, /RULES_ONLY/);
});

test('run() fails open and still records the attempt', async () => {
  const cl = fakeClient({ fail: true });
  const r = await I.run({ settings: ON, thesis: LONG, live: { size: 2, price: 30240 }, client: cl, dataDir: 'D:/tmp' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'HTTP 429');
  const rows = cl.calls.filter((c) => c.row).map((c) => c.row);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phase, 'in-trade');
  assert.equal(rows[0].state, 'INTACT');
});

test('in-trade.js cannot REACH an order path — checked structurally, on its requires', () => {
  // Deliberately not a grep of the whole file: the header comment NAMES
  // placeMarketOrder in order to say it never calls it, and a lexical check
  // would fail on the sentence promising the opposite. What matters is what the
  // module can reach, so this reads its require() list.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'in-trade.js'), 'utf8');
  const requires = [];
  const re = /require\((['"])([^'"]+)\1\)/g;
  let hit = null;
  while ((hit = re.exec(src)) !== null) requires.push(hit[2]);
  assert.ok(requires.length > 0, 'expected at least one require to check');
  for (const m of requires) {
    assert.ok(!/mcp|trading|order|bridge|broker/i.test(m), 'in-trade.js requires ' + m + ' — it must not reach an order path');
  }
  assert.deepEqual(requires.slice().sort(), ['./fallback-ladder', './typesafe-battery', './typesafe-client']);
});

test('no member of the order-placing surface exists on the module', () => {
  for (const forbidden of ['placeMarketOrder', 'placeOrder', 'closePosition', 'cancelOrder', 'confirm', 'exit']) {
    assert.equal(typeof I[forbidden], 'undefined', 'in-trade.js must not export ' + forbidden);
  }
});

test('a trade under water says so, rather than blaming a peak it never kept', () => {
  // The case a live call caught: peak +0.4R, now -0.25R. The old order reported
  // "given back 0.7R from its best of 0.4R" — true, and useless. The trade is
  // simply negative, and that is the sentence.
  const s = I.evaluate({ size: 2, price: 30190, heldMs: 60000, peakR: 0.4 }, LONG, ON);
  assert.equal(s.state, 'WEAKENING');
  assert.match(s.reason, /the trade is -0\.3R/);
  assert.ok(!/given back/.test(s.reason), 'a negative trade must not be described as a give-back');
});

test('give-back is only ever reported for a trade that is still green', () => {
  const s = I.evaluate({ size: 2, price: 30250, heldMs: 60000, peakR: 2.5 }, LONG, ON);
  assert.equal(s.state, 'WEAKENING');
  assert.match(s.reason, /given back/);
});
test('inTradeSettings reads rules.json and survives junk', () => {
  assert.equal(I.inTradeSettings({}).enabled, false);
  assert.equal(I.inTradeSettings({ inTrade: { enabled: true } }).enabled, true);
  assert.equal(I.inTradeSettings({ inTrade: { timeStopMinutes: 'soon' } }).timeStopMinutes, I.DEFAULTS.timeStopMinutes);
  assert.equal(I.inTradeSettings({ inTrade: { maxMessagesPerTrade: 0 } }).maxMessagesPerTrade, I.DEFAULTS.maxMessagesPerTrade);
});
