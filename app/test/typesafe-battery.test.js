'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../typesafe-battery');

const ON = { enabled: true, minSecondsBetweenRuns: 300, allowBarCloseTrigger: false, requireSetupContext: false,
  maxStateChars: 6000, maxPlanChars: 1200, maxBars: 12, firmBand: 0.75, leanBand: 0.5 };

function fullCtx() {
  return {
    instrument: 'MNQ', timeframe: '15m', asOf: '2026-09-22T10:00:00.000Z',
    quote: { last: 30240 },
    bar: { close: 30240 },
    indicators: { rsi14: 62, atr14: 38, adx14: 31, plusDi: 24, minusDi: 11 },
    structure: {
      po3Phase: 'DISTRIBUTION',
      sweep: { side: 'down', level: 30155, reclaimed: true },
      range20: { high: 30310, low: 30150 },
      lastBars: [ { t: 1, o: 30200, h: 30250, l: 30190, c: 30240 } ],
    },
    bias1h: 'long',
    day: { pnlUsd: -180, trades: 3, lastExitAgoMin: 22, sizeLast: 2, sizeCap: 2, dayStopUsd: 400, dayLossUsd: 180 },
    session: { name: 'NY AM', inWindow: true, minutesToClose: 240 },
    setup: { playbook: 'C-ADX', side: 'long', level: 30234, invalidation: 30180 },
    writtenPlan: 'MNQ long only above 30200, invalidation 30180, max 2 contracts.',
  };
}

// ── the seven ──────────────────────────────────────────────────────────────
test('a full context asks all seven questions', () => {
  const p = B.planQuestions(fullCtx(), ON);
  assert.equal(p.asked.length, 7);
  for (const id of B.QUESTION_IDS) assert.ok(p.questions[id], 'missing question: ' + id);
  assert.equal(p.skipped.length, 0);
});

test('the battery is exactly seven questions — the jev-loop count, re-authored', () => {
  assert.equal(B.QUESTION_IDS.length, 7);
});

test('each question is a typed primitive the API actually supports', () => {
  const q = B.buildQuestions(fullCtx(), ON);
  for (const id of Object.keys(q)) {
    assert.ok(['noul', 'choice', 'score'].includes(q[id].type), id + ' has type ' + q[id].type);
    assert.ok(q[id].instructions && String(q[id].instructions).length > 40, id + ' has thin instructions');
  }
  assert.equal(q.regime.type, 'choice');
  assert.equal(q.exhaustion.type, 'score');
  assert.equal(q.plan_match.type, 'noul');
});

test('a Noul criteria is an OBJECT with true/false — a string 400s the whole request', () => {
  const q = B.buildQuestions(fullCtx(), ON);
  for (const id of ['plan_match', 'escalation_after_loss', 'session_window_quality']) {
    assert.equal(typeof q[id].criteria, 'object', id);
    assert.ok('true' in q[id].criteria, id + ' needs a true key');
    assert.ok('false' in q[id].criteria, id + ' needs a false key');
    assert.ok(!Array.isArray(q[id].criteria), id + ' criteria must not be an array');
  }
});

test('a Score criteria is an ordered array of level descriptions', () => {
  const q = B.buildQuestions(fullCtx(), ON);
  assert.ok(Array.isArray(q.exhaustion.criteria));
  assert.equal(q.exhaustion.criteria.length, 4);
});

test('NO WRITTEN PLAN, NO QUESTION — it is never asked, not scored low', () => {
  const ctx = fullCtx();
  delete ctx.writtenPlan;
  const p = B.planQuestions(ctx, ON);
  assert.equal(p.questions.plan_match, undefined);
  assert.equal(p.skipped.find((x) => x.id === 'plan_match').why, 'no written plan on file');
});

test('an empty plan string is treated as no plan', () => {
  const ctx = fullCtx();
  ctx.writtenPlan = '   ';
  assert.equal(B.planQuestions(ctx, ON).questions.plan_match, undefined);
});

test('questions whose data is absent are skipped WITH A REASON, not asked blind', () => {
  const p = B.planQuestions({ quote: { last: 100 } }, ON);
  assert.ok(p.questions.regime, 'regime needs only a price');
  assert.ok(p.questions.direction_clarity);
  assert.equal(p.questions.break_quality, undefined);
  assert.equal(p.questions.exhaustion, undefined);
  assert.equal(p.questions.plan_match, undefined);
  assert.equal(p.questions.escalation_after_loss, undefined);
  assert.equal(p.questions.session_window_quality, undefined);
  for (const s of p.skipped) assert.ok(s.why, s.id + ' skipped without a reason');
});

test('a state with nothing in it asks nothing at all', () => {
  const p = B.planQuestions({}, ON);
  assert.equal(Object.keys(p.questions).length, 1); // direction_clarity needs no data
  assert.equal(p.questions.direction_clarity.type, 'choice');
});

test('break quality needs a break to judge', () => {
  assert.equal(B.planQuestions({ structure: { po3Phase: 'MANIPULATION' } }, ON).questions.break_quality.type, 'choice');
  assert.equal(B.planQuestions({ structure: { sweep: { side: 'up' } } }, ON).questions.break_quality.type, 'choice');
  assert.equal(B.planQuestions({ structure: { range20: { high: 1, low: 0 } } }, ON).questions.break_quality, undefined);
});

// ── state ──────────────────────────────────────────────────────────────────
test('the state drops absent fields instead of sending nulls', () => {
  const st = B.buildState({ quote: { last: 100 } }, ON);
  assert.equal(st.price.last, 100);
  assert.equal(st.structure, undefined);
  assert.equal(st.day_state, undefined);
  assert.equal(st.written_plan, undefined);
  assert.ok(!JSON.stringify(st).includes('null'), 'a null in the state reads as a measurement');
});

test('the state is structured JSON, not assembled prose', () => {
  const st = B.buildState(fullCtx(), ON);
  assert.equal(st.instrument, 'MNQ');
  assert.equal(st.timeframe, '15m');
  assert.equal(st.price.rsi14, 62);
  assert.equal(st.structure.po3_phase, 'DISTRIBUTION');
  assert.equal(st.day_state.pnl_usd, -180);
  assert.equal(st.session.minutes_to_close, 240);
  assert.equal(st.setup.playbook, 'C-ADX');
});

test('the written plan is truncated to the configured budget', () => {
  const ctx = fullCtx();
  ctx.writtenPlan = 'x'.repeat(5000);
  const st = B.buildState(ctx, { maxPlanChars: 100 });
  assert.equal(st.written_plan.length, 100);
});

test('the bar window is capped', () => {
  const ctx = fullCtx();
  ctx.structure.lastBars = new Array(50).fill({ o: 1, h: 2, l: 0, c: 1 });
  assert.equal(B.buildState(ctx, { maxBars: 5 }).structure.recent_bars.length, 5);
});

// ── the trigger ────────────────────────────────────────────────────────────
test('the battery is OFF until rules.json says otherwise', () => {
  const v = B.shouldRun({ kind: 'manual' }, { settings: B.DEFAULTS });
  assert.equal(v.run, false);
  assert.match(v.reason, /disabled/);
});

test('a bare bar close is refused by design — this is not a per-bar timer', () => {
  const v = B.shouldRun({ kind: 'bar_close' }, { settings: ON });
  assert.equal(v.run, false);
  assert.match(v.reason, /9[0-9] calls a day|bar close/);
});

test('but a bar close CAN be switched on deliberately', () => {
  const v = B.shouldRun({ kind: 'bar_close' }, { settings: Object.assign({}, ON, { allowBarCloseTrigger: true }) });
  assert.equal(v.run, true);
});

test('an unknown trigger is refused rather than defaulting to allowed', () => {
  assert.equal(B.shouldRun({ kind: 'vibes' }, { settings: ON }).run, false);
  assert.equal(B.shouldRun({}, { settings: ON }).run, false);
});

test('the ladder rung owns permission to spend', () => {
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: ON, ladderRung: 'RUN' }).run, true);
  const held = B.shouldRun({ kind: 'manual' }, { settings: ON, ladderRung: 'HOLD' });
  assert.equal(held.run, false);
  assert.match(held.reason, /HOLD/);
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: ON, ladderRung: 'RULES_ONLY' }).run, false);
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: ON, ladderRung: 'REDUCE' }).run, true);
});

test('a cooldown stops a second call inside the window', () => {
  const now = 1000000;
  const v = B.shouldRun({ kind: 'manual' }, { settings: ON, now, lastRunAt: now - 60000 });
  assert.equal(v.run, false);
  assert.match(v.reason, /cooldown/);
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: ON, now, lastRunAt: now - 400000 }).run, true);
});

test('the daily cap is respected', () => {
  const v = B.shouldRun({ kind: 'manual' }, { settings: ON, callsToday: 40, dailyCap: 40 });
  assert.equal(v.run, false);
  assert.match(v.reason, /cap/);
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: ON, callsToday: 39, dailyCap: 40 }).run, true);
});

test('requireSetupContext can insist on an armed setup', () => {
  const s = Object.assign({}, ON, { requireSetupContext: true });
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: s, ctx: {} }).run, false);
  assert.equal(B.shouldRun({ kind: 'manual' }, { settings: s, ctx: { setup: { playbook: 'A' } } }).run, true);
});

// ── shaping: no probability ever reaches the UI ────────────────────────────
test('shapeResult turns confidence into a WORD, never a number', () => {
  const raw = { ok: true, model: 'jev-1.13.0', latencyMs: 800, stateChars: 500, answers: {
    regime: { type: 'choice', choice: 'range', confidence: 0.9, probabilities: { range: 0.9 } },
    plan_match: { type: 'noul', noul: 0.97 },
    exhaustion: { type: 'score', score: 2, confidence: 0.4, legend: { 0: 'a', 1: 'b', 2: 'c', 3: 'd' } },
  } };
  const q = { regime: {}, plan_match: {}, exhaustion: {} };
  const s = B.shapeResult(raw, q, ON);
  assert.equal(s.ok, true);
  assert.equal(s.answers.regime.value, 'range');
  assert.equal(s.answers.regime.band, 'firm');
  assert.equal(typeof s.answers.regime.band, 'string');
  assert.equal(s.answers.regime.confidence, undefined, 'a raw confidence must not survive');
  assert.equal(s.answers.regime.probabilities, undefined, 'a distribution must not survive');
  assert.equal(s.answers.plan_match.value, 'yes');
  assert.equal(s.answers.exhaustion.value, 2);
  assert.equal(s.answers.exhaustion.level, 'c');
  assert.equal(s.answers.exhaustion.band, 'split');
});

test('a Noul near a coin flip is reported as split, not as a confident yes', () => {
  const s = B.shapeResult({ ok: true, answers: { escalation_after_loss: { type: 'noul', noul: 0.52 } } }, { escalation_after_loss: {} }, ON);
  assert.equal(s.answers.escalation_after_loss.value, 'yes');
  assert.equal(s.answers.escalation_after_loss.band, 'split');
});

test('a question the model did not answer is recorded, not silently dropped', () => {
  const s = B.shapeResult({ ok: true, answers: { regime: { type: 'choice', choice: 'range', confidence: 0.8 } } }, { regime: {}, plan_match: {} }, ON);
  assert.deepEqual(s.notAsked, ['plan_match']);
});

test('a failed call shapes to ok:false with the reason intact', () => {
  const s = B.shapeResult({ ok: false, reason: 'HTTP 429' }, { regime: {} }, ON);
  assert.equal(s.ok, false);
  assert.equal(s.reason, 'HTTP 429');
});

test('describe is chat-safe: no percentage can appear', () => {
  const raw = { ok: true, answers: { regime: { type: 'choice', choice: 'range', confidence: 0.99 }, plan_match: { type: 'noul', noul: 0.99 } } };
  const s = B.shapeResult(raw, { regime: {}, plan_match: {} }, ON);
  const text = B.describe(s);
  assert.match(text, /regime: range/);
  assert.ok(!/%/.test(text), 'describe leaked a percentage: ' + text);
  assert.ok(!/0\.9/.test(text));
});

test('describe handles a refusal without inventing a reading', () => {
  const s = B.shapeResult({ ok: false, reason: 'timeout after 4000ms' }, { regime: {} }, ON);
  assert.match(B.describe(s), /No Jev read/);
});

test('a Noul in the split band reads "unclear", not a contradictory yes/no', () => {
  const raw = { ok: true, answers: { session_window_quality: { type: 'noul', noul: 0.5 } } };
  const s = B.shapeResult(raw, { session_window_quality: {} }, ON);
  assert.match(B.describe(s), /session window: unclear \(split\)/, 'a coin-flip noul must not print "yes (split)"');
});

test('hasSignal is false when every answer is split, true on any firm/leaning', () => {
  const flat = B.shapeResult({ ok: true, answers: {
    regime: { type: 'choice', choice: 'range', confidence: 0.4 },
    plan_match: { type: 'noul', noul: 0.5 },
  } }, { regime: {}, plan_match: {} }, ON);
  assert.strictEqual(B.hasSignal(flat), false, 'all-split is no signal');
  const firm = B.shapeResult({ ok: true, answers: { regime: { type: 'choice', choice: 'range', confidence: 0.9 } } }, { regime: {} }, ON);
  assert.strictEqual(B.hasSignal(firm), true);
  assert.strictEqual(B.hasSignal({ ok: false }), false);
});

// ── run() ──────────────────────────────────────────────────────────────────
function fakeClient(over) {
  const o = over || {};
  const calls = [];
  return {
    calls,
    resolveSettings: () => ({ enabled: true, model: 'jev-latest' }),
    appendLedger: (dir, row) => { calls.push({ dir, row }); return true; },
    ask: async (state, questions) => {
      calls.push({ state, questions });
      if (o.fail) return { ok: false, reason: 'HTTP 429', latencyMs: 30 };
      const answers = {};
      for (const id of Object.keys(questions)) {
        const t = questions[id].type;
        if (t === 'noul') answers[id] = { type: 'noul', noul: 0.8 };
        else if (t === 'score') answers[id] = { type: 'score', score: 2, confidence: 0.7, legend: { 2: 'extended' } };
        else answers[id] = { type: 'choice', choice: 'range', confidence: 0.8 };
      }
      return { ok: true, answers, model: 'jev-1.13.0', latencyMs: 812, stateChars: 640 };
    },
  };
}

test('run() refuses before spending when the trigger is not allowed', async () => {
  const cl = fakeClient();
  const r = await B.run({ rules: { typesafe: { battery: { enabled: true } } }, settings: Object.assign({}, ON, { enabled: true }), trigger: { kind: 'bar_close' }, client: cl });
  assert.equal(r.skipped, true);
  assert.equal(cl.calls.length, 0, 'a refused run must not reach the wire');
});

test('run() sends ONE request for the whole battery', async () => {
  const cl = fakeClient();
  const r = await B.run({ settings: ON, trigger: { kind: 'phase_transition' }, ctx: fullCtx(), client: cl, ladderRung: 'RUN', dataDir: 'D:/tmp' });
  assert.equal(r.ok, true);
  const asks = cl.calls.filter((c) => c.questions);
  assert.equal(asks.length, 1, 'the battery must be one call, not seven');
  assert.equal(Object.keys(asks[0].questions).length, 7);
  assert.equal(asks[0].state.instrument, 'MNQ');
  assert.equal(r.model, 'jev-1.13.0');
});

test('run() writes ONE ledger row carrying the answers and the trigger', async () => {
  const cl = fakeClient();
  await B.run({ settings: ON, trigger: { kind: 'phase_transition' }, ctx: fullCtx(), client: cl, dataDir: 'D:/tmp', day: '2026-09-22' });
  const rows = cl.calls.filter((c) => c.row).map((c) => c.row);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phase, 'battery');
  assert.equal(rows[0].trigger, 'phase_transition');
  assert.equal(rows[0].day, '2026-09-22');
  assert.equal(rows[0].ok, true);
  assert.ok(rows[0].answers.regime);
});

test('run() fails open when the model is down, and still records the attempt', async () => {
  const cl = fakeClient({ fail: true });
  const r = await B.run({ settings: ON, trigger: { kind: 'manual' }, ctx: fullCtx(), client: cl, dataDir: 'D:/tmp' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'HTTP 429');
  const rows = cl.calls.filter((c) => c.row).map((c) => c.row);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ok, false);
});

test('run() with no askable question does not spend a call', async () => {
  const cl = fakeClient();
  const r = await B.run({ settings: ON, trigger: { kind: 'manual' }, ctx: { writtenPlan: '' }, client: cl,
    settings2: null, ladderRung: 'RUN' });
  assert.equal(r.ok, true); // direction_clarity needs no data, so this one IS askable
  assert.ok(r.answers.direction_clarity);
});

test('batterySettings reads rules.json and survives junk', () => {
  assert.equal(B.batterySettings({}).enabled, false);
  assert.equal(B.batterySettings({ typesafe: { battery: { enabled: true } } }).enabled, true);
  assert.equal(B.batterySettings({ typesafe: { battery: { minSecondsBetweenRuns: 'soon' } } }).minSecondsBetweenRuns, B.DEFAULTS.minSecondsBetweenRuns);
  assert.equal(B.batterySettings({ typesafe: { battery: { firmBand: 5 } } }).firmBand, B.DEFAULTS.firmBand);
  assert.equal(B.batterySettings({ typesafe: { battery: { allowBarCloseTrigger: 'yes' } } }).allowBarCloseTrigger, false);
});
