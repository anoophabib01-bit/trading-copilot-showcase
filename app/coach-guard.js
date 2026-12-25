'use strict';
/* ── coach-guard.js — the advisory-only guard for the two Cycle Coaches ─────
 * (2026-09-23). The per-trade and per-day coaches are DeepSeek prose writers.
 * Their ONLY job is to explain what the deterministic verdicts already
 * measured. This module is the one line between their output and the chat
 * pane that proves it stays advisory: if a coach reply contains a line that
 * reads like an order instruction, that line is flagged, stripped, and the
 * archived record keeps the flags — so a model that starts writing trade
 * instructions is caught, named and logged instead of silently coaching him
 * into a trade.
 *
 * WHY IT IS PATTERN-BASED AND NOT A SECOND MODEL. The patterns below are the
 * exact shapes a real order path would use (TRADE_TICKET is the machine line
 * the Judge emits; placeMarketOrder/handleTradeConfirm are the only code that
 * can act). Deterministic patterns cannot hallucinate, cost nothing, and run
 * on every coach reply — which is what a guard on a live-money surface needs.
 *
 * WHAT IT NEVER DOES. It does not rewrite meaning, does not suppress numbers,
 * and does not block a coach from speaking. A clean reply passes through
 * untouched; a flagged reply has only the flagged LINES removed and is still
 * broadcast with a guard notice. The guard is a label and a stripper, not an
 * editor and not an enforcer — handleTradeConfirm remains the only order path.
 *
 * PURE. Unit-tested in test/coach-guard.test.js.
 */

// Ordered patterns. First match per line wins; each names WHY the line is
// forbidden so the archive can say which shape fired.
const PATTERNS = Object.freeze([
  {
    id: 'trade-ticket',
    re: /\bTRADE_TICKET\b/i,
    why: 'the machine line the Judge emits; only handleTradeConfirm may act on one',
  },
  {
    id: 'place-order',
    re: /\b(place|submit|send|enter)\s+(a\s+|an\s+|the\s+)?(market|limit|stop)\s+order\b/i,
    why: 'an order placement instruction; no coach may write one',
  },
  {
    id: 'size-directive',
    re: /\b(trade|take|put)\s+\d+\s*(contracts?|lots?|mnq|mgc)\b/i,
    why: 'a sizing instruction; sizing is rules.json + the guards, never a coach',
  },
  {
    id: 'close-position',
    re: /\bclose\s+(the\s+|your\s+|this\s+)?(position|trade)\b/i,
    why: 'a close instruction; the protection and he close trades, not a coach',
  },
  {
    id: 'flatten',
    re: /\bflatten\b/i,
    why: 'a flatten instruction — the same as close, in one word',
  },
  {
    id: 'move-level',
    re: /\bmove\s+(the\s+|your\s+)?(stop|target)\b/i,
    why: 'a stop/target modification instruction',
  },
  {
    id: 'set-level',
    re: /\b(set|change|raise|lower)\s+(the\s+)?(stop|target|size)\b/i,
    why: 'a stop/target/size modification instruction',
  },
]);

/** The per-line scan. Returns every flagged line with its pattern id. */
function guard(text) {
  const lines = String(text || '').split(/\r?\n/);
  const flags = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const p of PATTERNS) {
      if (p.re.test(line)) { flags.push({ line: i, text: line, pattern: p.id, why: p.why }); break; }
    }
  }
  return { ok: flags.length === 0, flags };
}

/** The text with flagged lines removed, rest joined back in order. */
function clean(text) {
  const g = guard(text);
  if (g.ok) return text;
  const lines = String(text || '').split(/\r?\n/);
  const drop = {};
  for (const f of g.flags) drop[f.line] = true;
  return lines.filter(function (_, i) { return !drop[i]; }).join('\n');
}

/** The one-line guard notice for chat. States the action, never hides it. */
function describe(g) {
  if (!g || g.ok) return null;
  return '🛡 ADVISORY GUARD — removed ' + g.flags.length
    + ' line' + (g.flags.length === 1 ? '' : 's') + ' that read like an order instruction ('
    + g.flags.map(function (f) { return f.pattern; }).join(', ') + '). The coach speaks, it never orders.';
}

module.exports = { PATTERNS, guard, clean, describe };
