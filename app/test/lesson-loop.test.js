'use strict';
// ── Tests for lesson-loop modules ─────────────────────────────────────────────

const assert = require('node:assert');

// ── lesson-analyzer ───────────────────────────────────────────────────────────
{
  const { analyze, immediateCause, patternCause, environmentalCause } = require('../lesson-analyzer');

  const ctx = {
    mistakeKind: 'oversize',
    trade: { pnl: -340, size: 4, side: 'BUY', holdSeconds: 120, flags: ['oversize'] },
    patternMemory: { count: 7, days: 19, totalCost: 4180, trend: 'worsening' },
    violationAccum: { score: 78, streak: 2, recentViolations: ['cooldownBreach', 'perTradeStopBreach'] },
    sessionArc: { arcColor: 'red', lossStreak: 2, givebackTotal: 180 },
    carryRisk: { hasCarry: true, positions: 1, totalPnl: -180 },
    biasTracker: { htfBias: 'BULLISH', statedBias: 'BULLISH', counterBias: false },
    intentGate: { invalidation: 'break below 21280', consistentWithPlan: 'yes' },
    jessiCoaching: { lastAdvice: 'size stays at 2 after a loss', adviceCount: 3, ignoredCount: 1 },
    chatHistory: { lastMessage: 'I need to make back yesterday', sentiment: 'emotional' },
  };

  const result = analyze(ctx);
  assert.ok(result.immediate, 'immediate cause exists');
  assert.ok(result.pattern, 'pattern cause exists');
  assert.ok(result.environmental, 'environmental cause exists');
  assert.ok(result.primary, 'primary cause selected');
  console.log('PASS: lesson-analyzer captures all 3 layers');
}

// ── lesson-generator ──────────────────────────────────────────────────────────
{
  const { generate, pickType, guardText } = require('../lesson-generator');

  const ctx = {
    mistakeKind: 'oversize',
    trade: { pnl: -340, size: 4 },
  };
  const rootCause = { layer: 'pattern', label: 'This is the 7th time in 19 days. Total cost: $4,180.' };
  const eff = { text: 0.5, numeric: 0.9, delay: 0.3, question: 0.6 };

  const lesson = generate('oversize', rootCause, eff);
  assert.ok(lesson.id, 'lesson has id');
  assert.strictEqual(lesson.mistakeKind, 'oversize');
  assert.strictEqual(lesson.type, 'numeric', 'high numeric effectiveness = numeric guard');
  assert.ok(lesson.guard.includes('locked'), 'guard mentions lock');
  assert.strictEqual(lesson.status, 'active');
  assert.strictEqual(lesson.cleanDays, 0);
  console.log('PASS: lesson-generator picks adaptive type');
}

// ── lesson-checker ────────────────────────────────────────────────────────────
{
  const { checkActiveLessons, checkLesson } = require('../lesson-checker');

  // Oversize check with size violation
  const lesson1 = { id: 'l1', mistakeKind: 'oversize', type: 'text', guard: '...' };
  const result = checkLesson(lesson1, { currentSize: 4, committedSize: 2 });
  assert.strictEqual(result.blocked, false, 'text lesson = warning only');
  assert.strictEqual(result.warning, true);
  console.log('PASS: text lesson = warning');

  const numericLesson = { id: 'l2', mistakeKind: 'oversize', type: 'numeric', guard: '...' };
  const r2 = checkLesson(numericLesson, { currentSize: 4, committedSize: 2 });
  assert.strictEqual(r2.blocked, true, 'numeric lesson = block');
  console.log('PASS: numeric lesson = block');

  // No active lessons
  const r3 = checkActiveLessons([], {});
  assert.strictEqual(r3.activeCount, 0);
  assert.strictEqual(r3.warnings.length, 0);
  assert.strictEqual(r3.blocks.length, 0);
  console.log('PASS: no lessons = no checks');
}

// ── lesson-grader ─────────────────────────────────────────────────────────────
{
  const { gradeAdherence, checkAdherence } = require('../lesson-grader');

  const lesson = { id: 'l1', mistakeKind: 'oversize', type: 'numeric', guard: '...' };

  // Violation
  const lesson1 = { id: 'l1', mistakeKind: 'oversize', type: 'numeric', guard: '...', status: 'active' };
  const r1 = gradeAdherence({ size: 4, committedSize: 2 }, [lesson1]);
  assert.strictEqual(r1.followed, 0);
  assert.strictEqual(r1.violated.length, 1);
  assert.strictEqual(r1.score, 0);
  console.log('PASS: gradeAdherence detects violation');

  // Compliance
  const lesson2 = { id: 'l2', mistakeKind: 'oversize', type: 'numeric', guard: '...', status: 'active' };
  const r2 = gradeAdherence({ size: 2, committedSize: 2 }, [lesson2]);
  assert.strictEqual(r2.followed, 1);
  assert.strictEqual(r2.score, 100);
  console.log('PASS: gradeAdherence detects compliance');

  // No active lessons
  const r3 = gradeAdherence({ size: 4 }, []);
  assert.strictEqual(r3.score, 100);
  console.log('PASS: no lessons = 100% adherence');
}

// ── lesson-effectiveness ──────────────────────────────────────────────────────
{
  const { defaultState, recordOutcome, successRate, effectivenessByType, bestType } = require('../lesson-effectiveness');

  let state = defaultState();
  assert.strictEqual(successRate(state, 'text'), 0, 'no data = 0%');
  console.log('PASS: effectiveness starts at 0');

  state = recordOutcome(state, 'text', 'graduated');
  assert.strictEqual(successRate(state, 'text'), 1, '1/1 = 100%');
  console.log('PASS: graduated = 100%');

  state = recordOutcome(state, 'text', 'failed');
  assert.strictEqual(successRate(state, 'text'), 0.5, '1/2 = 50%');
  console.log('PASS: mixed outcomes = 50%');

  state = recordOutcome(state, 'numeric', 'graduated');
  state = recordOutcome(state, 'numeric', 'graduated');
  state = recordOutcome(state, 'numeric', 'graduated');
  const best = bestType(state);
  assert.strictEqual(best.type, 'numeric', 'numeric 3/3 = best type');
  assert.strictEqual(best.rate, 1);
  console.log('PASS: bestType picks highest success rate');

  const eff = effectivenessByType(state);
  assert.strictEqual(eff.text, 0.5);
  assert.strictEqual(eff.numeric, 1);
  console.log('PASS: effectivenessByType returns all rates');
}

// ── weekly-story ──────────────────────────────────────────────────────────────
{
  const { assemble, renderText } = require('../weekly-story');

  const input = {
    weekRollup: {
      grossPnl: 1200,
      giveback: 400,
      tradeCount: 15,
      sessions: [
        { date: '2026-12-14', pnl: 300 },
        { date: '2026-12-15', pnl: -100 },
        { date: '2026-12-16', pnl: 500 },
        { date: '2026-12-17', pnl: 200 },
      ],
    },
    failureChain: {},
    patternMemory: {
      mistakes: {
        oversize: { count: 3, cost: 800 },
        revenge: { count: 1, cost: 150 },
      },
      activeLessons: 2,
      trend: 'improving',
      trendEvidence: 'oversize down from 5x last week to 3x',
    },
    adviceStore: { total: 10, followed: 7 },
    lessonEffectiveness: { text: { tried: 2, graduated: 1 }, numeric: { tried: 3, graduated: 3 } },
  };

  const result = assemble(input);
  assert.ok(result.generated);
  assert.strictEqual(result.story.summary.grossPnl, 1200);
  assert.strictEqual(result.story.summary.giveback, 400);
  assert.strictEqual(result.story.summary.netPnl, 800);
  assert.strictEqual(result.story.bestDay.pnl, 500);
  assert.strictEqual(result.story.worstDay.pnl, -100);
  assert.strictEqual(result.story.topMistakes.length, 2);
  assert.strictEqual(result.story.topMistakes[0].kind, 'oversize');
  console.log('PASS: weekly-story assembles data');

  const text = renderText(result);
  assert.ok(text.includes('WEEKLY BEHAVIOR STORY'));
  assert.ok(text.includes('$1,200'));
  assert.ok(text.includes('$800'));
  assert.ok(text.includes('oversize'));
  assert.ok(text.includes('improving'));
  console.log('PASS: weekly-story renders readable text');
}

// ── lesson-context ────────────────────────────────────────────────────────────
{
  const { capture } = require('../lesson-context');
  const ctx = capture('oversize', { tradeId: 't1', pnl: -340, size: 4, side: 'BUY', holdSeconds: 120, flags: ['oversize'] }, {
    patternMemory: { count: 7, totalCost: 4180, days: 19, trend: 'worsening' },
    sessionArc: { arcColor: 'red', lossStreak: 2 },
    carryRisk: { hasCarry: true },
  });
  assert.strictEqual(ctx.mistakeKind, 'oversize');
  assert.strictEqual(ctx.trade.pnl, -340);
  assert.strictEqual(ctx.patternMemory.count, 7);
  assert.ok(ctx.sessionArc, 'sessionArc in context');
  console.log('PASS: lesson-context captures 9-source snapshot');
}

console.log('\nAll advanced lesson-loop tests passed.');
