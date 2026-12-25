'use strict';
/* ── ai-decision-gate-shadow-store.js — the disk half of the shadow ──────────
 *
 * Split from ai-decision-gate-shadow.js for the same reason pattern-memory and
 * pattern-memory-store are split: the rules are the part worth testing
 * exhaustively and should not need a temp directory to exercise.
 *
 * DATA/ai_gate_shadow/<trading-day>.jsonl — append-only, one record per line.
 *
 * WHY APPEND-ONLY, AND WHY DERIVED-ENOUGH TO DELETE
 * This ledger is the evidence that would justify promoting the AI gate from
 * shadow to live. Evidence that can be rewritten is not evidence. But it is
 * also not the only copy of anything — every order it describes is already in
 * day_trades and the live-event log — so a corrupt ledger is recoverable by
 * deleting the file, at the cost of the days it covered. That is the right
 * trade for a file nothing enforces against.
 *
 * NEVER THROWS. This store sits downstream of a live order path. A disk error
 * here must cost a missing line in a research ledger and nothing else, so every
 * function returns {ok, error} instead of raising.
 */

const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 1;

function dirFor(dataDir) { return path.join(dataDir, 'ai_gate_shadow'); }
function fileFor(dataDir, day) { return path.join(dirFor(dataDir), String(day) + '.jsonl'); }

function append(dataDir, day, record) {
  const out = { ok: false, error: null };
  try {
    if (!record) { out.ok = true; return out; }
    fs.mkdirSync(dirFor(dataDir), { recursive: true });
    const line = JSON.stringify(Object.assign({ v: SCHEMA_VERSION }, record)) + '\n';
    fs.appendFileSync(fileFor(dataDir, day), line, 'utf8');
    out.ok = true;
  } catch (e) { out.error = e.message; }
  return out;
}

/** Every record for one day, newest last. A malformed line is skipped, not fatal. */
function read(dataDir, day) {
  try {
    const raw = fs.readFileSync(fileFor(dataDir, day), 'utf8');
    const rows = [];
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { rows.push(JSON.parse(t)); } catch (_) { /* a torn line is not a reason to lose the day */ }
    }
    return rows;
  } catch (_) { return []; }
}

/**
 * What the shadow has to show for itself. Reports `days` and `records` so a
 * surface can say "armed 3 weeks ago, 0 records" — the same honesty
 * armed-detectors.js enforces — rather than implying coverage it does not have.
 */
function summary(dataDir) {
  const out = { days: 0, records: 0, lookaheadViolations: 0, firstDay: null, lastDay: null };
  let files = [];
  try { files = fs.readdirSync(dirFor(dataDir)).filter((f) => f.endsWith('.jsonl')).sort(); }
  catch (_) { return out; }
  out.days = files.length;
  if (files.length) {
    out.firstDay = files[0].replace(/\.jsonl$/, '');
    out.lastDay = files[files.length - 1].replace(/\.jsonl$/, '');
  }
  for (const f of files) {
    for (const r of read(dataDir, f.replace(/\.jsonl$/, ''))) {
      out.records += 1;
      if (r && r.lookahead && r.lookahead.ok === false) out.lookaheadViolations += 1;
    }
  }
  return out;
}

module.exports = { SCHEMA_VERSION, append, read, summary, dirFor, fileFor };
