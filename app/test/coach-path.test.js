'use strict';
// ── coach-path.test.js (2026-09-23) ────────────────────────────────────────
// The corrected path and the day review are DETERMINISTIC templates filled
// from Jev's typed labels. These tests pin three things: every resolved
// verdict has a path (never an undefined line), the labels actually steer
// which fixed sentence comes out, and no template ever contains an order
// word (the wording-level half of advisory-only; the guard is the boundary).

const { test } = require('node:test');
const assert = require('node:assert');
const CP = require('../coach-path');

test('every resolved verdict has a non-empty path', () => {
  for (const v of ['skipped-WINNER', 'exited-early-WINNER', 'exited-early-LOSS', 'followed-plan-LOSS']) {
    const lines = CP.tradePath({ verdict: v }, {});
    assert.ok(lines.length > 0, v + ' returned no path');
    assert.ok(lines[0].length > 10, v + ' path is empty-ish: ' + JSON.stringify(lines[0]));
  }
});

test('the skip labels steer the skipped-WINNER path', () => {
  const a = CP.tradePath({ verdict: 'skipped-WINNER' }, { skip_reason: 'not at the desk' })[0];
  const b = CP.tradePath({ verdict: 'skipped-WINNER' }, { skip_reason: 'no conviction' })[0];
  assert.notStrictEqual(a, b, 'two different skip reasons must produce two different fixes');
  assert.match(a, /at the desk/, 'not-at-the-desk fix must name the desk');
  assert.match(b, /conviction|default/, 'conviction fix must name conviction');
});

test('the exit driver steers the exited-early-WINNER path', () => {
  const a = CP.tradePath({ verdict: 'exited-early-WINNER' }, { what_drove_exit: 'fear' })[0];
  assert.match(a, /fear/, 'fear-driven early exit must be named');
});

test('the measured dollars are quoted in the path, never invented', () => {
  const lines = CP.tradePath({ verdict: 'exited-early-WINNER', leftOnTableUsd: 41.8 }, {});
  const joined = lines.join('\n');
  assert.match(joined, /\$41\.80/, 'leftOnTableUsd must be quoted when present');
  const without = CP.tradePath({ verdict: 'exited-early-WINNER' }, {}).join('\n');
  assert.doesNotMatch(without, /left on the table: \$/, 'must not invent a dollar figure');
});

test('dayReview is a fixed 4-line shape filled with counted facts', () => {
  const lines = CP.dayReview({ day: '2026-09-23', trades: 2, pnl: 13.5, skippedWinners: 1, takenLosers: 0, distanceUsd: 2535.6 }, { repeat_habit: 'hold winners to target', stop_habit: 'exiting winners early' });
  assert.strictEqual(lines.length, 4, 'must be exactly 4 lines');
  assert.match(lines[0], /2 trades/);
  assert.match(lines[0], /13\.50/);
  assert.match(lines[1], /[Ss]kipped winners 1/);
  assert.match(lines[1], /2535\.60/);
  assert.match(lines[2], /hold winners to target/);
  assert.match(lines[3], /exiting winners early/);
});

test('dayReview pads to 4 lines when labels are missing', () => {
  const lines = CP.dayReview({ day: 'x', trades: 0, pnl: 0 }, {});
  assert.strictEqual(lines.length, 4);
});

test('NO template line contains an order word (advisory wording by construction)', () => {
  const banned = /\b(place|submit|enter)\s+(a\s+)?(market|limit|stop)\s+order\b|\bTRADE_TICKET\b|\b(close|flatten)\s+(the\s+)?(position|trade)\b|\b(move|set|raise|lower)\s+(the\s+)?(stop|target|size)\b/i;
  for (const v of ['skipped-WINNER', 'exited-early-WINNER', 'exited-early-LOSS', 'followed-plan-LOSS']) {
    const lines = CP.tradePath({ verdict: v }, { what_drove_exit: 'fear', skip_reason: 'no conviction' });
    for (const line of lines) assert.ok(!banned.test(line), v + ' template line reads like an order: ' + line);
  }
  const day = CP.dayReview({ day: 'x', trades: 1, pnl: 1 }, { repeat_habit: 'hold winners to target', stop_habit: 'sizing up after losses' });
  for (const line of day) assert.ok(!banned.test(line), 'day line reads like an order: ' + line);
});
