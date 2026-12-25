'use strict';
// ── broadcast-listener.test.js (2026-09-24) ────────────────────────────────
// P3.9: a broadcast with no listener reads exactly like a working feature —
// the 2026-09-23 jev-battery bug and the 2026-09-24 protection-event sweep both
// were exactly this. This test makes it structural: every WS message type the
// server BROADCASTS must have a case in ws-client.js, or be an explicit
// request/response pair consumed by resolvePending (which carries a reqId, not
// a case). Add a new broadcast without a case and this test names it.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const ws = fs.readFileSync(path.join(APP, 'renderer', 'ws-client.js'), 'utf8')
  // 2026-11-03: the V3 screen's own socket helper is a listener too. Types the
  // Classic screen never shows (receipts, Rulebook, stop watch) live only there.
  + ' ' + fs.readFileSync(path.join(APP, 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');

// Request/response types sent with a reqId and resolved via resolvePending —
// they are consumed by the caller, not the switch. Anything else that is
// neither a case nor on this list is a dead broadcast.
const REQ_RESP = new Set([
  'reply-audit-data', 'reviews-loaded', 'journal-saved', 'bar-record-data',
]);

function broadcastTypes(src) {
  const types = new Set();
  // broadcast({ type: 'x', ... }) — type is the first key by convention.
  const re1 = /broadcast\(\s*\{[^}]{0,160}type:\s*'([a-z0-9-]+)'/gis;
  for (const m of src.matchAll(re1)) types.add(m[1]);
  // broadcast(Object.assign({ type: 'x', ... })) — the trade-ticket offer.
  const re2 = /broadcast\(Object\.assign\(\{[^}]{0,160}type:\s*'([a-z0-9-]+)'/gis;
  for (const m of src.matchAll(re2)) types.add(m[1]);
  return types;
}

function caseTypes(src) {
  const set = new Set();
  for (const m of src.matchAll(/case '([a-z0-9-]+)':/g)) set.add(m[1]);
  return set;
}

test('every server broadcast has a ws-client listener (or is req/resp)', () => {
  const types = broadcastTypes(srv);
  const cases = caseTypes(ws);
  assert.ok(types.size > 10, 'sanity: the extractor found a reasonable number of broadcasts (' + types.size + ')');
  const dead = [...types].filter((t) => !cases.has(t) && !REQ_RESP.has(t));
  assert.deepStrictEqual(dead, [], 'dead broadcasts (no case, no reqId): ' + dead.join(', '));
});
