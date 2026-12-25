'use strict';
// ── autonomy-exec.test.js (2026-09-23) ─────────────────────────────────────
// The fail-closed cases come FIRST on purpose. This module's whole job is to say
// no, and a test file that opens with the happy path is one where a permissive
// regression can be introduced without any existing case going red — the same
// trap autonomy-ticket.test.js names in its own header.

const test = require('node:test');
const assert = require('node:assert');

const exec = require('../autonomy-exec');

// A ticket that autonomy-ticket.decideTicket would actually emit for C-ADX.
function OFFER(over) {
  return Object.assign({
    emit: true,
    reason: 'C-ADX may place orders in LIVE and risks $248 at 2 contract(s)',
    mode: 'live',
    playbook: 'C-ADX',
    riskUsd: 248,
    payload: {
      sourceVerdictId: 'setup-abc123',
      side: 'buy', size: 2,
      stopPrice: 30718, targetPrice: 30904,
      symbol: 'MNQ1!', playbook: 'C-ADX', entry: 30780, riskUsd: 248, mode: 'live',
    },
  }, over || {});
}

// The gate granting CONTROL to C-ADX and nothing else.
function GATE(over) {
  return Object.assign({
    allowed: true, effectiveMode: 'live', blockers: [], livePlaybooks: ['C-ADX'],
  }, over || {});
}

function call(over) {
  return exec.decideAutoSubmit(Object.assign({
    offer: OFFER(), gate: GATE(), rules: { autonomyEnabled: true }, liveOrdersEnabled: true,
  }, over || {}));
}

// ── 1. FAIL-CLOSED ─────────────────────────────────────────────────────────

test('no offer at all → refused', () => {
  const d = call({ offer: null });
  assert.equal(d.submit, false);
  assert.match(d.reason, /no approvable ticket/);
});

test('an offer that did not emit → refused, and its own reason is carried through', () => {
  const d = call({ offer: { emit: false, reason: 'C-ADX is recording-only (shadow)', payload: null } });
  assert.equal(d.submit, false);
  assert.match(d.reason, /recording-only/, 'the upstream refusal must survive, not be flattened to its own');
});

test('an emitting offer with no payload → refused', () => {
  const d = call({ offer: { emit: true, payload: null } });
  assert.equal(d.submit, false);
  assert.match(d.reason, /no payload/);
});

test('A MISSING GATE RESULT IS A REFUSAL — the mode in state.json is never enough', () => {
  const d = call({ gate: null });
  assert.equal(d.submit, false);
  assert.match(d.reason, /gate result was not supplied/);
});

test('the gate holding the request at SHADOW → refused, and the blockers are named', () => {
  const d = call({ gate: GATE({ allowed: false, effectiveMode: 'shadow',
    blockers: ['needs 40 resolved trades for C-ADX, has 1'] }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /has not granted CONTROL/);
  assert.match(d.reason, /needs 40 resolved trades/, 'the blockers must reach the record — they are the answer to what is missing');
});

test('the gate granting ASSIST is not CONTROL → refused', () => {
  const d = call({ gate: GATE({ effectiveMode: 'assist' }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /has not granted CONTROL/);
});

test('allowed:true with a SHADOW effectiveMode → still refused (both fields are checked)', () => {
  const d = call({ gate: GATE({ allowed: true, effectiveMode: 'shadow' }) });
  assert.equal(d.submit, false);
});

test('CONTROL granted, but for a DIFFERENT playbook → refused', () => {
  const d = call({ gate: GATE({ livePlaybooks: ['B', 'A'] }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /not in the gate livePlaybooks list/);
});

test('an empty livePlaybooks list refuses rather than meaning "all"', () => {
  const d = call({ gate: GATE({ livePlaybooks: [] }) });
  assert.equal(d.submit, false);
});

test('autonomyEnabled false → refused even with a granted gate', () => {
  const d = call({ rules: { autonomyEnabled: false } });
  assert.equal(d.submit, false);
  assert.match(d.reason, /autonomy is disabled/);
});

test('live orders not enabled this session → refused', () => {
  const d = call({ liveOrdersEnabled: false });
  assert.equal(d.submit, false);
  assert.match(d.reason, /TV_ALLOW_LIVE_ORDERS/);
});

test('an unknown side is refused rather than defaulted to buy', () => {
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { side: 'long' }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /neither buy nor sell/);
});

test('a fractional or absent size is refused', () => {
  assert.equal(call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { size: 0.5 }) }) }).submit, false);
  assert.equal(call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { size: null }) }) }).submit, false);
  assert.equal(call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { size: '2' }) }) }).submit, true,
    'a numeric string from JSON is a real size, not a missing one');
});

test('NO STOP → refused. This is the naked-position case.', () => {
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { stopPrice: null }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /no stop price/);
});

test('NO TARGET → refused. Anoop asked for both, so a stop-only entry is not this feature.', () => {
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { targetPrice: null }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /no take-profit price/);
});

test('a stop at price 0 is a MISSING stop, not a free one', () => {
  // Number(null) === 0 and 0 is finite — the exact trap strictNumber was written
  // for. A stop of 0 on a 30780 entry is 30780 points of risk if it ever reached
  // the order path, so it must not be read as present-and-cheap.
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { stopPrice: 0 }) }) });
  assert.equal(d.submit, true, 'zero is a finite number, so it passes the null check');
  assert.equal(d.payload.stopPrice, 0);
  // and the downstream guard is what refuses it — asserted here so the division
  // of responsibility is explicit rather than assumed:
  const tcr = require('../trade-confirm-rules');
  const v = tcr.checkTradeAllowed({ perTradeMaxLoss: 300, sizeCap: 4, sizeFloor: 2, tradesPerDay: 12 },
    'eval', [], 2, { balance: 50245 }, { side: 'buy', stopPrice: 0, lastPrice: 30780, pointValue: 2, riskCapUsd: 300 });
  assert.equal(v.allowed, false);
  assert.match(v.reason, /wrong side|per-trade cap/);
});

test('a ticket with no symbol is refused', () => {
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { symbol: '' }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /no symbol/);
});

test('a ticket with no sourceVerdictId is refused — it is the dedup key', () => {
  const d = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { sourceVerdictId: '' }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /sourceVerdictId/);
});

test('an offer naming no playbook at all is refused', () => {
  const d = call({ offer: OFFER({ playbook: null,
    payload: Object.assign({}, OFFER().payload, { playbook: null }) }) });
  assert.equal(d.submit, false);
  assert.match(d.reason, /which playbook fired/);
});

// ── 2. THE HAPPY PATH ──────────────────────────────────────────────────────

test('CONTROL granted to C-ADX, complete ticket → submits', () => {
  const d = call();
  assert.equal(d.submit, true, d.reason);
  assert.equal(d.payload.side, 'buy');
  assert.equal(d.payload.qty, 2, 'size is mapped to qty, which is what handleTradeConfirm reads');
  assert.equal(d.payload.stopPrice, 30718);
  assert.equal(d.payload.targetPrice, 30904);
  assert.equal(d.payload.symbol, 'MNQ1!');
  assert.equal(d.payload.unattended, true);
});

test('the requestId is DERIVED from the setup, so a retry cannot double-place', () => {
  const a = call();
  const b = call();
  assert.equal(a.requestId, b.requestId, 'same setup → same key → trade-confirm-dedup refuses the second');
  assert.equal(a.requestId, 'auto-setup-abc123');
  assert.equal(a.payload.requestId, a.requestId);
});

test('two different setups get two different request ids', () => {
  const a = call();
  const b = call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { sourceVerdictId: 'setup-zzz' }) }) });
  assert.notEqual(a.requestId, b.requestId);
});

test('the payload carries riskUsd through so the refusal record can name the number', () => {
  assert.equal(call().payload.riskUsd, 248);
  assert.equal(call({ offer: OFFER({ payload: Object.assign({}, OFFER().payload, { riskUsd: undefined }) }) }).payload.riskUsd, null);
});

// ── 3. PLAYBOOK ALIASING ───────────────────────────────────────────────────

test('an engulf arriving as C or LTF-ENGULF is asked about as A', () => {
  // server.js routes every always-on engulf as Playbook A, and autonomy-ticket
  // canonicalises before deciding. If this module compared the RAW id against
  // the gate list, a granted A would be refused on a technicality.
  for (const raw of ['C', 'LTF-ENGULF']) {
    const d = call({
      offer: OFFER({ playbook: raw, payload: Object.assign({}, OFFER().payload, { playbook: raw }) }),
      gate: GATE({ livePlaybooks: ['A'] }),
    });
    assert.equal(d.submit, true, raw + ' should resolve to A and be granted: ' + d.reason);
  }
});

test('C-ADX and C are NOT the same playbook', () => {
  const d = call({ gate: GATE({ livePlaybooks: ['C'] }) });
  assert.equal(d.submit, false, 'a grant for the validity gate C must not grant C-ADX');
});

test('canonicalPlaybook is exported and leaves C-ADX alone', () => {
  assert.equal(exec.canonicalPlaybook('C-ADX'), 'C-ADX');
  assert.equal(exec.canonicalPlaybook('C'), 'A');
  assert.equal(exec.canonicalPlaybook(undefined), '');
});

// ── 4. THE PROPERTY THAT MATTERS MOST ──────────────────────────────────────

test('NOTHING HERE CAN PLACE AN ORDER: the result is data, and there is no side effect to find', () => {
  // The module has no imports and returns a plain object. If a future edit adds a
  // require, this test still passes — which is the point: the real guarantee is
  // structural (handleTradeConfirm is the only order path), and this asserts the
  // shape that keeps it that way, not a promise the module makes about itself.
  const d = call();
  assert.deepEqual(Object.keys(d).sort(), ['payload', 'playbook', 'reason', 'requestId', 'submit']);
  assert.equal(typeof d.payload, 'object');
  assert.equal(require('../autonomy-exec').decideAutoSubmit.length, 1, 'one argument object, no ambient state to reach for');
});
