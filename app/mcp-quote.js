'use strict';
/* ── mcp-quote.js — read a price out of an mcpBridge tool result (2026-09-22) ──
 *
 * WHY THIS EXISTS
 * mcpBridge.callTool() returns the RAW MCP envelope:
 *     { content: [ { type: 'text', text: '{"success":true,"last":30780,...}' } ] }
 * — NOT the parsed payload inside it. So `result.lastPrice` on the raw envelope is
 * undefined, and a caller that forgets to unwrap reads null forever without
 * throwing. Every other quote_get call site in server.js unwraps by hand; the ones
 * that did not are the ones that mattered.
 *
 * WHAT IT COST. handleTradeConfirm — the ONLY code path in this app that opens a
 * position — read the quote as `q && q.lastPrice` and got undefined on every call.
 * `lastPrice` stayed null, and checkTradeAllowed then refused every single order
 * with 'cannot price stop risk (missing entry price / point value / cap)'. The app
 * could not place an order at all, and nothing errored: it simply always said no,
 * and the refusal read like a conservative guard rather than a broken read.
 *
 * checkLiveTakeProfit had the same defect plus a second one — the quote payload's
 * field is `last`, and it only ever read `lastPrice` — so it was NaN twice over and
 * the live stop/target announcement never fired on any setup.
 *
 * Found 2026-09-22 by placing a real test trade. Every pure test passed; the only
 * way to see it was to exercise the live path and read the refusal.
 *
 * PURE. Unit-tested in test/mcp-quote.test.js.
 */

const PRICE_KEYS = ['last', 'lastPrice', 'close', 'price'];

/** The parsed payload inside an MCP tool result, or null. Pure. */
function quoteFromToolResult(res) {
  try {
    // An already-unwrapped payload is accepted rather than rejected: a caller
    // that has done the work must not be punished for it.
    if (res && typeof res === 'object' && !Array.isArray(res.content)) {
      if (typeof res.last === 'number' || typeof res.lastPrice === 'number' || typeof res.close === 'number') return res;
    }
    const raw = res && res.content && res.content[0] && res.content[0].text;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) { return null; }
}

/**
 * The last traded price, or null. NEVER a coerced zero.
 *
 * `Number(null)` is 0, and `0 <= stopPrice` is true — so a missing price turned
 * into 0 would read as 'the stop was hit' on every poll. Absence must stay
 * absence, the same rule as autonomy-modes.strictNumber and the oversize guard.
 */
function lastPriceFromToolResult(res) {
  const q = quoteFromToolResult(res);
  if (!q) return null;
  for (const k of PRICE_KEYS) {
    const n = Number(q[k]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

module.exports = { quoteFromToolResult, lastPriceFromToolResult, PRICE_KEYS };