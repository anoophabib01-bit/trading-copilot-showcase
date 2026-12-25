'use strict';
// Tests for autonomy-modes.js — the per-mode config layer.
//
// Originally written 2026-08-29 for a four-rung ladder
// (MYSELF -> SHADOW -> ASSIST -> CONTROL). Rewritten 2026-10-01 when Anoop
// collapsed it: "instead of confusing in 4 modes lets merge all the modes into
// just one as ASSIST."
//
// The properties worth testing here are the ones that protect real money:
//   - a config edit can only ever TIGHTEN risk, never widen it
//   - a mode that is not switched on cannot be entered
//   - OFF is incapable of executing no matter what the config says
//   - unattended execution is NOT EXPRESSIBLE — 'live' cannot be configured
//     back into existence
//   - a legacy persisted mode migrates toward SAFETY, per value
const test = require('node:test');
const assert = require('node:assert');
const m = require('../autonomy-modes.js');

// A minimal rules object in the real shape, so these tests do not depend on the
// live rules.json (which Anoop edits) staying at any particular value. ASSIST
// carries a cap of 200 against a global of 300 purely so the tightening rules
// below have something to measure; the deployed value is 300.
function rules(overrides) {
  return Object.assign({
    perTradeMaxLoss: 300,
    autonomyEnabled: true,
    autonomyModes: {
      assist: {
        enabled: true, sizes: [2], perTradeRiskCapUsd: 200,
        dailyLossCeilingUsd: 200, autoResetDaily: false,
        playbooks: ['A', 'B', 'LTF-ENGULF'],
      },
    },
  }, overrides || {});
}

// ── the two states ─────────────────────────────────────────────────────────

test('there are exactly two states: off and assist', () => {
  assert.deepEqual(m.MODES, ['off', 'assist']);
});

test('only ASSIST can execute, and OFF never can', () => {
  assert.equal(m.canExecute('off'), false);
  assert.equal(m.canExecute('assist'), true);
});

test('UNATTENDED EXECUTION IS NOT EXPRESSIBLE — live is gone by construction', () => {
  // The whole safety claim of the 2026-10-01 merge. CONTROL requested
  // unattended order placement; rules.json carried an ACTIVE evidence-bar
  // waiver granting it to C-ADX, so it was genuinely reachable. It must now be
  // impossible to reach through ANY configuration, not merely switched off.
  assert.equal(m.EXECUTING_MODES.has('live'), false);
  assert.equal(m.EXECUTING_MODES.size, 1, 'exactly one mode may execute, and it needs a click');
  assert.deepEqual([...m.EXECUTING_MODES], ['assist']);
  // There is no config key for it, so no rules.json block can address it.
  assert.equal(m.CONFIG_KEY.live, undefined);
  assert.equal(m.CONFIG_KEY.control, undefined);
  // And a rules file that tries to configure it configures NOTHING: the keys
  // are unread, so the block resolves to no enabled mode at all.
  const sneaky = rules({ autonomyModes: { live: { enabled: true }, control: { enabled: true } } });
  assert.equal(m.isModeEnabled(sneaky, 'live'), false,
    'a rules.json block naming only live/control enables nothing — those keys have no reader');
  assert.equal(m.isModeEnabled(sneaky, 'assist'), false,
    'and it does not accidentally arm ASSIST either');
  // A request for 'live' is honoured only at ASSIST, i.e. it now needs a click.
  assert.equal(m.normaliseMode('live'), 'assist');
});

// ── migration resolves toward safety, PER VALUE ────────────────────────────

test('MIGRATION: a stored "live" becomes ASSIST — tighter, not refused', () => {
  // live could place orders unattended. ASSIST places the same setups behind a
  // click. Honouring the intent (the app may act) at the safer of the two.
  assert.equal(m.migrateMode('live'), 'assist');
  assert.equal(m.migrateMode('control'), 'assist');
  assert.equal(m.canExecute('live'), true, 'it can still act — but only via ASSIST, which needs approval');
});

test('MIGRATION: a stored "shadow" becomes OFF, never ASSIST', () => {
  // The one migration that could cost money. SHADOW placed NOTHING. Mapping it
  // to ASSIST would silently grant order placement to a state that never had
  // it — a restart alone would have promoted a record-only mode into one that
  // can put real orders in front of him.
  assert.equal(m.migrateMode('shadow'), 'off');
  assert.equal(m.canExecute('shadow'), false, 'and it must remain incapable of executing');
});

test('MIGRATION: anything unknown reads as OFF, never as something permissive', () => {
  for (const bogus of ['LIVE!', 'auto', 'assistt', '', '   ', null, undefined, 42, {}, []]) {
    assert.equal(m.migrateMode(bogus), 'off', `${JSON.stringify(bogus)} should migrate to off`);
    assert.equal(m.canExecute(bogus), false);
  }
});

test('migration is case- and whitespace-insensitive', () => {
  // state.json is hand-editable and has been hand-edited.
  assert.equal(m.migrateMode('  LIVE  '), 'assist');
  assert.equal(m.migrateMode('Shadow'), 'off');
  assert.equal(m.migrateMode(' ASSIST'), 'assist');
});

test('normaliseMode and migrateMode are the SAME function, not two policies', () => {
  // 77 call sites use normaliseMode. If migration lived only in a separate
  // helper, every one of them would still read a legacy value raw.
  for (const v of ['live', 'shadow', 'control', 'assist', 'off', 'junk', null]) {
    assert.equal(m.normaliseMode(v), m.migrateMode(v), `disagreed on ${JSON.stringify(v)}`);
  }
});

// ── the safety property: config can only tighten ───────────────────────────

test('a mode config can NEVER loosen the global per-trade cap', () => {
  const evil = rules({ autonomyModes: { assist: { enabled: true, perTradeRiskCapUsd: 99999 } } });
  assert.equal(m.riskCapUsd(evil, 'assist'), 300, 'must clamp to the global perTradeMaxLoss');
});

test('a mode config CAN tighten the global cap', () => {
  assert.equal(m.riskCapUsd(rules(), 'assist'), 200);
});

test('a mode with no cap of its own inherits the global one', () => {
  const r = rules({ autonomyModes: { assist: { enabled: true, perTradeRiskCapUsd: null } } });
  assert.equal(m.riskCapUsd(r, 'assist'), 300);
});

test('ASSIST refuses the widest real Playbook B setup and accepts the median', () => {
  // Real numbers from the backtest: Playbook B stops ran 193 to 291 dollars of
  // risk at 2 contracts. Against a 200 cap the wide end must be refused, and
  // the refusal must NAME the limit so the record says which rule bit.
  assert.equal(m.checkOrderRisk(rules(), 'assist', 193).allowed, true);
  assert.equal(m.checkOrderRisk(rules(), 'assist', 291).allowed, false);
  assert.match(m.checkOrderRisk(rules(), 'assist', 291).reason,
    /exceeds the \$200 per-trade limit for ASSIST/);
});

test('risk that cannot be computed is REFUSED, never assumed small', () => {
  // Number(null), Number(''), Number([]) and Number(false) are all 0, and 0 is
  // finite — so a naive check reads a MISSING risk figure as a $0 risk and
  // waves it through every cap.
  for (const bad of [null, undefined, '', '  ', [], {}, false, NaN, Infinity, -Infinity, 'abc']) {
    const r = m.checkOrderRisk(rules(), 'assist', bad);
    assert.equal(r.allowed, false, `${JSON.stringify(bad)} must be refused`);
    assert.match(r.reason, /not computable/);
  }
});

// ── the enable flags ───────────────────────────────────────────────────────

test('the master kill switch beats the per-mode flag', () => {
  const r = rules({ autonomyEnabled: false });
  assert.equal(m.isModeEnabled(r, 'assist'), false);
  assert.equal(m.isModeEnabled(r, 'off'), true, 'OFF is always available');
});

test('enabled must be exactly true — a truthy typo does not arm the mode', () => {
  for (const typo of ['true', 'yes', 1, {}, [], 'TRUE']) {
    const r = rules({ autonomyModes: { assist: { enabled: typo } } });
    assert.equal(m.isModeEnabled(r, 'assist'), false,
      `${JSON.stringify(typo)} must not arm ASSIST`);
  }
});

test('a missing autonomyModes block behaves exactly like the feature is off', () => {
  const bare = { perTradeMaxLoss: 300, autonomyEnabled: true };
  assert.equal(m.isModeEnabled(bare, 'assist'), false);
  // but the resolved config must still be usable without guarding
  assert.deepEqual(m.modeConfig(bare, 'assist').sizes, [2]);
  assert.equal(m.modeConfig(bare, 'assist').perTradeRiskCapUsd, 300);
});

test('malformed rules never throw — the live path must not need a try/catch', () => {
  for (const bad of [null, undefined, 0, '', 'nope', [], { autonomyModes: 'no' }, { autonomyModes: 7 }]) {
    assert.doesNotThrow(() => m.modeConfig(bad, 'assist'));
    assert.doesNotThrow(() => m.isModeEnabled(bad, 'assist'));
    assert.doesNotThrow(() => m.riskCapUsd(bad, 'assist'));
    assert.doesNotThrow(() => m.checkOrderRisk(bad, 'assist', 100));
    assert.doesNotThrow(() => m.sizesFor(bad, 'assist'));
    assert.doesNotThrow(() => m.isSilent(bad, 'assist'));
  }
});

// ── sizes ──────────────────────────────────────────────────────────────────

test('sizes default to [2] — the real sizeCap and sizeFloor', () => {
  assert.deepEqual(m.sizesFor(rules(), 'assist'), [2]);
});

test('an empty or garbage sizes list falls back rather than recording nothing', () => {
  // A [4,6] misconfiguration recorded orders at sizes he never trades for
  // shadow's whole life, and the evidence read "0 resolved trades" forever.
  // Falling back to "no size" would be worse: it records nothing at all.
  for (const junk of [[], [0], [-1], ['x'], [null], 'nope', 42, {}]) {
    const r = rules({ autonomyModes: { assist: { enabled: true, sizes: junk } } });
    assert.deepEqual(m.sizesFor(r, 'assist'), [2], `${JSON.stringify(junk)} should fall back to [2]`);
  }
});

test('valid multi-size configs are preserved', () => {
  const r = rules({ autonomyModes: { assist: { enabled: true, sizes: [1, 2, 4] } } });
  assert.deepEqual(m.sizesFor(r, 'assist'), [1, 2, 4]);
});

// ── silence ────────────────────────────────────────────────────────────────

test('NO mode is silent by default any more — ASSIST showing the ticket IS the mechanism', () => {
  // SHADOW defaulted to silent: it ran WHILE Anoop traded his own account, and
  // its tickets in the chat made a live session confusing enough (2026-08-26)
  // that he switched the whole feature off. ASSIST is the opposite — silencing
  // it would remove the mode's only point.
  assert.equal(m.isSilent(rules(), 'assist'), false);
  assert.equal(m.isSilent(rules(), 'off'), false);
});

test('silence is still configurable, it just has no default-true mode', () => {
  const r = rules({ autonomyModes: { assist: { enabled: true, silent: true } } });
  assert.equal(m.isSilent(r, 'assist'), true, 'the field is still read');
});

// ── playbook allowlist ─────────────────────────────────────────────────────

test('ASSIST proposes only the playbooks on its allowlist', () => {
  assert.equal(m.isPlaybookAllowed(rules(), 'assist', 'A'), true);
  assert.equal(m.isPlaybookAllowed(rules(), 'assist', 'B'), true);
  assert.equal(m.isPlaybookAllowed(rules(), 'assist', 'ZZZ'), false);
});

test('C and the retired LTF-ENGULF both alias onto A', () => {
  // Every always-on engulf watcher is Playbook A since 2026-09-01; the real C
  // is a validity GATE that planEntry() refuses outright.
  const r = rules({ autonomyModes: { assist: { enabled: true, playbooks: ['A'] } } });
  assert.equal(m.isPlaybookAllowed(r, 'assist', 'C'), true);
  assert.equal(m.isPlaybookAllowed(r, 'assist', 'LTF-ENGULF'), true);
});

test('a missing playbook list does NOT silently mean "all playbooks"', () => {
  // A dropped config key must not quietly widen the grant. null means "no
  // per-mode restriction configured", which defers to the caller's own gates
  // rather than asserting permission.
  const r = rules({ autonomyModes: { assist: { enabled: true } } });
  assert.equal(m.modeConfig(r, 'assist').playbooks, null);
  assert.equal(m.isPlaybookAllowed(r, 'assist', 'anything'), true,
    'deferred to the caller, not granted by this module');
});

// ── labels ─────────────────────────────────────────────────────────────────

test('labels never drift between a badge and a log line', () => {
  assert.equal(m.label('off'), 'MYSELF');
  assert.equal(m.label('assist'), 'ASSIST');
  // and a legacy value is labelled by what it MIGRATED to, not what it was
  assert.equal(m.label('live'), 'ASSIST');
  assert.equal(m.label('shadow'), 'MYSELF');
  assert.deepEqual(Object.keys(m.LABELS).sort(), ['assist', 'off']);
});

test('every mode in MODES has a label, a default, and a knowable exec capability', () => {
  for (const mode of m.MODES) {
    assert.ok(m.LABELS[mode], mode + ' needs a label');
    assert.equal(typeof m.canExecute(mode), 'boolean');
    if (mode !== 'off') assert.ok(m.MODE_DEFAULTS[mode], mode + ' needs defaults');
  }
});
