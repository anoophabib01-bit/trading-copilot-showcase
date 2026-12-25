'use strict';
// ── autonomy-ticket.test.js (2026-09-22) ───────────────────────────────────
// Deliberately wired to the REAL playbook-registry and autonomy-modes rather
// than stubs. The reason this module exists is that canExecute() was previously
// called only from its own test — asserting against stubs would reproduce that
// exact blind spot one level up.

const test = require('node:test');
const assert = require('node:assert');

const ticket = require('../autonomy-ticket');
const registry = require('../playbook-registry');
const autonomyModes = require('../autonomy-modes');

function RULES(over) {
  return Object.assign({
    autonomyEnabled: true,
    perTradeMaxLoss: 600,
    sizeCap: 4,
    autonomyModes: {
      shadow:  { enabled: true,  silent: false, sizes: [2], perTradeRiskCapUsd: null },
      assist:  { enabled: true,  silent: false, sizes: [2], perTradeRiskCapUsd: 200 },
      control: { enabled: true,  silent: false, sizes: [2], perTradeRiskCapUsd: 200 },
    },
    playbookRegistry: {
      A:       { enabled: true, shadowOnly: false, sizes: [2] },
      B:       { enabled: true, shadowOnly: true,  sizes: [2] },
      C:       { enabled: true, shadowOnly: true,  sizes: [2] },
      'C-ADX': { enabled: true, shadowOnly: false, sizes: [2] },
      PO3:     { enabled: true, shadowOnly: true,  sizes: [2] },
    },
  }, over || {});
}

function PLAN(over) {
  return Object.assign({
    playbook: 'A', direction: 'BULLISH',
    entry: 20000, stop: 19960, target: 20100,
    riskPoints: 40, plannable: true, reason: null,
  }, over || {});
}

function call(over) {
  return ticket.decideTicket(Object.assign({
    rules: RULES(), mode: 'assist', playbook: 'A', plan: PLAN(),
    symbol: 'MNQ1!', setupId: 'abc123', pointValue: 2,
    registry: registry, autonomyModes: autonomyModes,
  }, over || {}));
}

test('a fired setup in ASSIST, on an unshadowed playbook, produces a ticket', () => {
  const d = call();
  assert.equal(d.emit, true, d.reason);
  assert.equal(d.payload.side, 'buy');
  assert.equal(d.payload.size, 2);
  assert.equal(d.payload.stopPrice, 19960);
  assert.equal(d.payload.targetPrice, 20100);
  assert.equal(d.payload.symbol, 'MNQ1!');
  assert.equal(d.riskUsd, 160);
});

test('the payload carries exactly the fields the existing ticket card consumes', () => {
  // renderTradeTicketCard reads sourceVerdictId, side, size, stopPrice,
  // targetPrice, symbol. tcConfirm then sends qty (= size) to the server. If a
  // name drifts here the card silently renders empty inputs, so it is pinned.
  const d = call();
  for (const k of ['sourceVerdictId', 'side', 'size', 'stopPrice', 'targetPrice', 'symbol']) {
    assert.ok(d.payload[k] !== undefined, 'missing ' + k);
  }
  assert.match(d.payload.sourceVerdictId, /^setup-/);
});

test('SHADOW never offers a ticket — it records', () => {
  const d = call({ mode: 'shadow' });
  assert.equal(d.emit, false);
  assert.match(d.reason, /cannot place orders/i);
});

test('OFF never offers a ticket', () => {
  assert.equal(call({ mode: 'off' }).emit, false);
});

test('CONTROL\'s wire name is live, and it may place orders', () => {
  assert.equal(call({ mode: 'live' }).emit, true);
});

test('THE ENFORCEMENT: a shadowOnly playbook is refused even in CONTROL', () => {
  // This is the assertion the whole module exists for. Before it, shadowOnly was
  // drawn by the UI and consulted by nothing.
  const d = call({ mode: 'live', playbook: 'B' });
  assert.equal(d.emit, false);
  assert.match(d.reason, /recording-only/i);
});

test('an engulf arriving as C is judged as Playbook A, not as the gate', () => {
  const d = call({ playbook: 'C' });
  assert.equal(d.emit, true, d.reason);
  assert.equal(d.playbook, 'A');
});

test('the retired LTF-ENGULF alias resolves the same way', () => {
  assert.equal(call({ playbook: 'LTF-ENGULF' }).emit, true);
});

test('PO3 is informational and never becomes a ticket', () => {
  const d = call({ mode: 'live', playbook: 'PO3' });
  assert.equal(d.emit, false);
  assert.match(d.reason, /analysis|no entry/i);
});

test('a playbook switched OFF in the registry is refused', () => {
  const rules = RULES();
  rules.playbookRegistry.A.enabled = false;
  const d = call({ rules: rules });
  assert.equal(d.emit, false);
  assert.match(d.reason, /switched OFF/i);
});

test('risk over the mode cap is refused with the reason, not waved through', () => {
  // 100pt x $2 x 2 = $400 against a $200 cap.
  const d = call({ plan: PLAN({ stop: 19900 }) });
  assert.equal(d.emit, false);
  assert.match(d.reason, /\$400 risk exceeds the \$200/i);
});

test('risk exactly at the cap is allowed', () => {
  // 50pt x $2 x 2 = $200 == cap. The rule is "exceeds", so this must pass.
  const d = call({ plan: PLAN({ stop: 19950 }) });
  assert.equal(d.emit, true, d.reason);
  assert.equal(d.riskUsd, 200);
});

test('an unpriceable symbol is refused rather than assumed small', () => {
  assert.equal(call({ pointValue: null }).emit, false);
  assert.equal(call({ pointValue: 0 }).emit, false);
  assert.equal(call({ pointValue: 'abc' }).emit, false);
});

test('a missing symbol is refused — an order needs an address', () => {
  assert.equal(call({ symbol: null }).emit, false);
});

test('an unpriced plan is refused', () => {
  assert.equal(call({ plan: PLAN({ stop: null }) }).emit, false);
  assert.equal(call({ plan: PLAN({ target: undefined }) }).emit, false);
});

test('a stop level with the entry is refused', () => {
  const d = call({ plan: PLAN({ stop: 20000 }) });
  assert.equal(d.emit, false);
  assert.match(d.reason, /level with the entry/i);
});

test('an unplannable plan is refused and says why', () => {
  const d = call({ plan: PLAN({ plannable: false, reason: 'risk too small' }) });
  assert.equal(d.emit, false);
  assert.match(d.reason, /risk too small/);
});

test('a direction that is neither bull nor bear is refused, never defaulted', () => {
  assert.equal(call({ plan: PLAN({ direction: 'SIDEWAYS' }) }).emit, false);
  assert.equal(call({ plan: PLAN({ direction: null }) }).emit, false);
});

test('BEARISH maps to a sell', () => {
  const d = call({ plan: PLAN({ direction: 'BEARISH', stop: 20040, target: 19900 }) });
  assert.equal(d.emit, true, d.reason);
  assert.equal(d.payload.side, 'sell');
});

test('a mode switched off in rules.json offers nothing', () => {
  const rules = RULES();
  rules.autonomyModes.assist.enabled = false;
  assert.equal(call({ rules: rules }).emit, false);
});

test('the autonomyEnabled master switch turns ticketing off entirely', () => {
  assert.equal(call({ rules: RULES({ autonomyEnabled: false }) }).emit, false);
});

test('a silent mode records without offering', () => {
  const rules = RULES();
  rules.autonomyModes.assist.silent = true;
  const d = call({ rules: rules });
  assert.equal(d.emit, false);
  assert.match(d.reason, /silent/i);
});

test('an absent module refuses rather than assuming permission', () => {
  assert.equal(call({ registry: null }).emit, false);
  assert.equal(call({ autonomyModes: null }).emit, false);
  assert.equal(call({ registry: {} }).emit, false);
});

test('a missing plan refuses', () => {
  assert.equal(call({ plan: null }).emit, false);
});

test('no ticket is ever offered when the mode cannot execute, whatever else is true', () => {
  for (const m of ['off', 'shadow', 'nonsense', '', null, undefined]) {
    const d = call({ mode: m });
    assert.equal(d.emit, false, 'mode ' + String(m) + ' produced a ticket');
    assert.equal(d.payload, null);
  }
});
