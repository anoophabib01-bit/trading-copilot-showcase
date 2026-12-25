'use strict';
// ── advice-capture.test.js (LOOP_CLOSURE_PLAN T2/T3) ──────────────────────
// Pins the two properties the plan demands be proven by test, not by eye:
// 1. a 'verdict' or 'uncheckable' record is never graded by the daily grader —
//    grade()'s default branch returns null for kinds outside its switch;
// 2. records written graded:true at capture time never re-enter openChecks(),
//    so the open list cannot grow without bound across grading passes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const grader = require('../advice-grader');
const store = require('../advice-store');

const FACTS = { maxSize: 4, tradeCount: 3, losses: 2, tradedAtAll: true, tradesAfterLossN: 1, skippedWinners: 0, exitedEarlyWinners: 0, overCapCount: 0, givebackUsd: 0 };

test('grade() leaves kind:verdict and kind:uncheckable alone (default branch)', () => {
  assert.equal(grader.grade({ kind: 'verdict', go: true }, FACTS), null);
  assert.equal(grader.grade({ kind: 'uncheckable' }, FACTS), null);
});

test('openChecks() does not return capture-time graded:true records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advice-capture-'));
  store.append(dir, { kind: 'verdict', source: 'judge', go: true, graded: true, held: null, deferred: true, ts: 1001, day: '2026-10-13', text: 'GO' });
  store.append(dir, { kind: 'uncheckable', source: 'post-session', checkable: false, graded: true, held: null, deferred: true, ts: 1002, day: '2026-10-13', text: 'be more disciplined' });
  store.append(dir, { kind: 'sizeCap', cap: 6, ts: 1003, day: '2026-10-13', text: 'cap at 6' });
  const open = store.openChecks(dir, '2026-10-13');
  assert.deepEqual(open.map((r) => r.kind), ['sizeCap'], 'only the real open check should be returned');
});

test('markGraded leaves pre-graded deferred records untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advice-capture-mg-'));
  store.append(dir, { kind: 'verdict', source: 'judge', go: true, graded: true, held: null, deferred: true, ts: 2001, day: '2026-10-13' });
  store.append(dir, { kind: 'sizeCap', cap: 6, ts: 2002, day: '2026-10-13' });
  const ok = store.markGraded(dir, { ts: 2002, kind: 'sizeCap', day: '2026-10-13' }, { held: true, evidence: 'max size 4' });
  assert.equal(ok, true);
  const rows = store.readAll(dir);
  const verdict = rows.find((r) => r.kind === 'verdict');
  assert.equal(verdict.deferred, true, 'the deferred verdict must survive a grading pass byte-for-byte');
  assert.equal(verdict.held, null);
});
