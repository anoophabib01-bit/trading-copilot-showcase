'use strict';
// ── who gets to spend, and whose answers are kept ───────────────────────────
//
// J5 of JEV_GAP_PLAN.md (2026-10-02). Two gaps that are the same gap seen twice:
// the surfaces that spend the most are the ones with the least to show, and the
// surfaces whose answers could be measured were the ones being thrown away.
//
// ── THE BUDGET ─────────────────────────────────────────────────────────────
// maxCallsPerDay was ONE shared counter, first come. Measured: on 2026-09-25
// in-trade took 121 of 138 calls and on 2026-10-01 it took 84 of 96, while an R
// was computable on 3.9% of its reads. The battery and the router are the only two
// surfaces whose answers are joined to outcomes and can therefore ever be judged —
// and they are exactly the two a long scalping day starves. Nothing reported it,
// because a refused call and a disabled feature looked identical.
//
// ── THE STORE ──────────────────────────────────────────────────────────────
// answer-store.js is the free-tuning half of this whole layer: a stored answer
// carries its full probability DISTRIBUTION, so moving a confidence cutoff is
// arithmetic over data already on disk rather than weeks of waiting. Its own
// header calls it "the highest-value thing left".
//
// It was fed from ONE call site. After three weeks it held 20 rows, all router,
// and the sweep could only ever re-score the router. The battery (101 calls),
// in-trade (280) and the exit battery all received answers with full distributions
// and discarded every one. That is why firmBand/leanBand are still the guessed
// 0.75/0.5 while 286 of 471 battery answers come back "split" — the bands were
// never fitted to anything because there was nothing to fit them to.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const client = require('../typesafe-client.js');
const answerStore = require('../answer-store.js');
const battery = require('../typesafe-battery.js');
const inTrade = require('../in-trade.js');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

const settings = (over) => Object.assign({
  enabled: true, key: 'k', backend: 'typesafe', model: 'jev-latest',
  maxCallsPerDay: 150, reserveForMeasured: 40, maxStateChars: 6000,
}, over || {});

test('the reserved surfaces are the ones whose answers can be judged', () => {
  assert.deepStrictEqual(client.RESERVED_SURFACES.slice().sort(), ['battery', 'router']);
});

test('an unreserved surface is cut off at (cap - reserve), and told why', () => {
  // 110 of 150 is the open budget; the last 40 belong to the measured surfaces.
  assert.strictEqual(client.shouldCall(settings(), { callsToday: 109, surface: 'in-trade' }).call, true);

  const v = client.shouldCall(settings(), { callsToday: 110, surface: 'in-trade' });
  assert.strictEqual(v.call, false, 'in-trade must not eat the reserved share');
  // NAMED, never silent. "the battery is off" and "the battery was starved by
  // in-trade" must not look the same — that is the entire reason this exists.
  assert.match(v.reason, /unreserved budget is spent/);
  assert.match(v.reason, /110\/110 of a 150 cap/, 'the numbers must be in the reason');
  assert.match(v.reason, /battery and router/, 'and who the reserve is for');
  assert.match(v.reason, /"in-trade"/, 'and which surface was refused');
});

test('the reserved surfaces can spend into the reserve, but not past the cap', () => {
  for (const surface of client.RESERVED_SURFACES) {
    assert.strictEqual(client.shouldCall(settings(), { callsToday: 140, surface }).call, true,
      surface + ' must be able to use the reserved share');
    // A floor, not a quota: they are still bound by the overall cap.
    const v = client.shouldCall(settings(), { callsToday: 150, surface });
    assert.strictEqual(v.call, false, surface + ' is still capped overall');
    assert.match(v.reason, /daily call cap reached/);
  }
});

test('an un-updated caller is never blocked by a budget it does not know about', () => {
  // Omitting `surface` keeps the pre-J5 behaviour exactly. A surface that cannot
  // name itself is also NOT given the reservation, which is the right default:
  // a floor has to be earned by being nameable.
  assert.strictEqual(client.shouldCall(settings(), { callsToday: 140 }).call, true);
  assert.strictEqual(client.shouldCall(settings(), { callsToday: 150 }).call, false);
});

test('reserveForMeasured 0 restores one shared counter', () => {
  // The escape hatch, so the change is reversible from rules.json alone.
  const s = settings({ reserveForMeasured: 0 });
  assert.strictEqual(client.shouldCall(s, { callsToday: 149, surface: 'in-trade' }).call, true);
  assert.strictEqual(client.shouldCall(s, { callsToday: 150, surface: 'in-trade' }).call, false);
});

test('the shipped rules carry a reserve that leaves room for both halves', () => {
  const r = require('../rules.json');
  const cap = Number(r.typesafe.maxCallsPerDay);
  const res = Number(r.typesafe.reserveForMeasured);
  assert.ok(Number.isFinite(cap) && Number.isFinite(res), 'both must be configured');
  assert.ok(res > 0 && res < cap, 'a reserve of 0 or of the whole cap is not a reserve: ' + res + '/' + cap);
  // The measured surfaces used ~125 calls in 13 days, so a reserve well above their
  // real daily rate is not generous, it is simply not binding on them.
  assert.ok(cap - res >= 50, 'the unreserved share must still be usable for everything else');
});

test('every surface names itself to the budget', () => {
  // An unnamed ask() is judged against the overall cap only and holds no
  // reservation, so the cost report cannot attribute it and a starve cannot be
  // diagnosed.
  for (const name of ['battery', 'router', 'in-trade', 'exit', 'exit-day'] /* oversize-confirm left with the order code, 2026-11-20 */) {
    assert.ok(SERVER.includes("surface: '" + name + "'"), 'the ' + name + ' surface must name itself');
  }
  // And the two modules must forward it rather than letting it default silently.
  const b = fs.readFileSync(path.join(APP, 'typesafe-battery.js'), 'utf8');
  const i = fs.readFileSync(path.join(APP, 'in-trade.js'), 'utf8');
  assert.match(b, /surface: o\.surface \|\| 'battery'/);
  assert.match(i, /surface: o\.surface \|\| 'in-trade'/);
});

test('per-surface call counts can be read back, so a starve is diagnosable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jevbudget-'));
  fs.mkdirSync(path.join(dir, 'typesafe'), { recursive: true });
  const rows = [
    { day: '2026-10-02', phase: 'in-trade' }, { day: '2026-10-02', phase: 'in-trade' },
    { day: '2026-10-02', phase: 'battery' }, { day: '2026-10-01', phase: 'router' },
    'this line is corrupt and must not be fatal',
  ].map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n');
  fs.writeFileSync(path.join(dir, 'typesafe', 'calls.jsonl'), rows + '\n');

  const by = client.callsTodayBySurface(dir, '2026-10-02');
  assert.deepStrictEqual(by, { 'in-trade': 2, battery: 1 }, 'grouped by surface, scoped to the day');
  assert.strictEqual(client.callsToday(dir, '2026-10-02'), 3, 'and the total still agrees');
  // A missing ledger is an empty answer, not a throw: this runs on a live path.
  assert.deepStrictEqual(client.callsTodayBySurface(path.join(dir, 'nope'), '2026-10-02'), {});
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the battery and in-trade store their answers WHERE the distribution still exists', () => {
  // shapeResult() strips probabilities and the numeric confidence on purpose —
  // TYPESAFE_SPEC.md forbids a confidence reaching any surface as a number. So the
  // store has to be fed from inside run(), where `raw` is still in scope. Attaching
  // the raw to the shaped result instead would put a numeric confidence back onto
  // the object the UI receives, defeating that construction.
  for (const [name, src] of [
    ['typesafe-battery.js', fs.readFileSync(path.join(APP, 'typesafe-battery.js'), 'utf8')],
    ['in-trade.js', fs.readFileSync(path.join(APP, 'in-trade.js'), 'utf8')],
  ]) {
    const i = src.indexOf('o.store(o.dataDir, raw,');
    assert.ok(i > 0, name + ' must store the RAW answer, not the shaped one');
    // The CALL site, not the declaration — `function shapeResult(raw,` appears far
    // earlier in the file and would make this assertion pass for the wrong reason.
    assert.ok(src.indexOf('= shapeResult(raw') > i, name + ' must store before shaping');
  }

  // And the SHAPED output must still carry no numeric confidence. Asserted on a
  // real shaped result rather than on the function source: shapeResult legitimately
  // READS a.confidence to derive the band word, so searching its text for the word
  // "confidence" proves nothing about what it emits.
  const raw = {
    ok: true, model: 'jev-1.13', latencyMs: 400, stateChars: 500,
    answers: {
      regime: { type: 'choice', choice: 'trend_up', probabilities: { trend_up: 0.9 }, confidence: 0.9 },
      exhaustion: { type: 'score', score: 1.5, legend: { 1: 'Room' }, confidence: 0.6 },
    },
  };
  const qs = { regime: { type: 'choice' }, exhaustion: { type: 'score' } };
  for (const [name, shaped] of [
    ['battery', battery.shapeResult(raw, qs, battery.DEFAULTS)],
    ['in-trade', inTrade.shapeResult(raw, qs, inTrade.DEFAULTS)],
  ]) {
    const json = JSON.stringify(shaped.answers);
    assert.ok(!/confidence/.test(json), name + ' must not emit a confidence: ' + json);
    assert.ok(!/0\.9|0\.6/.test(json.replace(/"value":[^,}]*/g, '')),
      name + ' must not leak the raw confidence as a number: ' + json);
    assert.match(json, /"band":"(firm|leaning|split)"/, name + ' must emit the band WORD instead');
  }
});

test('one recorder, fed by all four surfaces', () => {
  assert.match(SERVER, /function jevStoreAnswers\(dataDir, raw, meta\)/, 'there must be one recorder');
  // The router's own site used to carry the only appendRecords call and a comment
  // claiming it was "the only place an answer is received". Both are gone.
  const direct = (SERVER.match(/answerStore\.appendRecords\(/g) || []).length;
  assert.strictEqual(direct, 1, 'only the shared recorder may append; found ' + direct + ' call sites');
  for (const surface of ['router', 'exit']) {
    assert.ok(SERVER.includes("surface: '" + surface + "'"), surface + ' must reach the recorder');
  }
  assert.match(SERVER, /store: jevStoreAnswers,/, 'the modules must be given the recorder');
});

test('a question id is namespaced by surface, so two surfaces cannot be pooled', () => {
  const i = SERVER.indexOf('function jevStoreAnswers(');
  const body = SERVER.slice(i, i + 2600);
  assert.match(body, /question: surface \+ ':' \+ qid/,
    'two surfaces asking a similarly named question must not be folded into one '
    + 'population when the bands are fitted — that would fit one band to two things');
});

test('an answer with no setupId is stored but can never be falsely scored', () => {
  // in-trade reads are not keyed to a signal. Recording them with a fabricated key
  // would join them to the wrong trade, which is worse than leaving them unscored.
  const rec = answerStore.buildRecord({
    setupId: null, question: 'in-trade:trade_grade',
    answer: { score: 1.1, probabilities: { 0: 0.2, 1: 0.5, 2: 0.3 }, confidence: 0.62 },
  });
  assert.strictEqual(rec.setupId, null);
  assert.strictEqual(rec.outcome, null, 'a null outcome is PENDING, never a loss');
  // withOutcomes must leave it alone rather than matching it to anything.
  const [out] = answerStore.withOutcomes([rec], { 'A:BULLISH:1': { outcome: true, points: 10 } });
  assert.strictEqual(out.outcome, null, 'an unkeyed record must stay unscored');
  // And the distribution survives, which is the whole reason to store it.
  assert.deepStrictEqual(rec.probabilities, { 0: 0.2, 1: 0.5, 2: 0.3 });
  assert.strictEqual(rec.confidence, 0.62);
});

test('the outcome join already existed — it was starved, not missing', () => {
  // Recorded because the plan listed "build the outcome join" as work. It was
  // already there and correct; the only thing wrong was that three of four
  // surfaces never wrote a record for it to join.
  assert.strictEqual(typeof answerStore.withOutcomes, 'function');
  assert.match(SERVER, /answerStore\.withOutcomes\(records, outcomes\)/,
    'the sweep endpoint already joins stored answers to resolved outcomes');
  const rec = answerStore.buildRecord({
    setupId: 'A:BULLISH:1', question: 'exit:mistake_class',
    answer: { choice: 'skipped_plan', probabilities: { skipped_plan: 0.58 }, confidence: 0.58 },
  });
  const [scored] = answerStore.withOutcomes([rec], { 'A:BULLISH:1': { outcome: true, points: 12 } });
  assert.strictEqual(scored.outcome, true, 'a keyed record scores as soon as the signal resolves');
  assert.strictEqual(scored.points, 12);
});
