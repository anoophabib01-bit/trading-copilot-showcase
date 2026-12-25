'use strict';
/* ── advice-store.js — the append-only record of checkable advice (2026-09-24) ──
 * Every coaching artifact that carries a machine-checkable instruction is
 * recorded here with an OPEN status; the daily grader then marks it held /
 * broken / uncheckable against the next measured day. The RECORDS are
 * append-only and derived (like pattern-memory-store): a lost record can be
 * re-created by re-running the coach that produced it. The GRADES cannot —
 * each grade was computed against a day that has passed, and re-running the
 * grader later grades against different facts. (LOOP_CLOSURE_PLAN.md T1.)
 *
 * PURE I/O, no decisions. The grading itself lives in advice-grader.js.
 */

const fs = require('fs');
const path = require('path');
const atomicWrite = require('./atomic-write');

function fileFor(dataDir) { return path.join(dataDir, 'coaches', 'advice.jsonl'); }

function append(dataDir, rec) {
  try {
    const f = fileFor(dataDir);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, JSON.stringify(rec) + '\n', 'utf8');
    return true;
  } catch (e) { return false; }
}

function readAll(dataDir) {
  try {
    return fs.readFileSync(fileFor(dataDir), 'utf8').trim().split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
}

/** Open (ungraded) checks issued on or before a given day. */
function openChecks(dataDir, day) {
  return readAll(dataDir).filter(function (r) {
    return r && !r.graded && (day == null || String(r.day || '') <= String(day));
  });
}

/** Mark a record graded by its identity (source + kind + day + ts). */
function markGraded(dataDir, rec, outcome, gradedDay) {
  try {
    const f = fileFor(dataDir);
    const rows = readAll(dataDir);
    const next = rows.map(function (r) {
      if (r && r.ts === rec.ts && r.kind === rec.kind && r.day === rec.day) {
        return Object.assign({}, r, { graded: true, held: outcome && outcome.held != null ? outcome.held : null, evidence: outcome && outcome.evidence, gradedDay: gradedDay || null });
      }
      return r;
    });
    atomicWrite.writeAtomic(f, next.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n', 'utf8');
    return true;
  } catch (e) { return false; }
}

module.exports = { append, readAll, openChecks, markGraded };
