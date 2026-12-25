'use strict';
// ── live-status-waiver.test.js ─────────────────────────────────────────────
// Written 2026-09-23, when a CONTROL granted on a WAIVER and a CONTROL earned
// on a track record had to produce visibly different pages: sessions/Now.md is
// the surface Anoop reads before walking away from the machine, and the one
// place that could tell him "C-ADX is trading on an override you granted" must
// not say nothing at all.
//
// REWRITTEN 2026-10-01. CONTROL no longer exists — the modes collapsed to
// OFF <-> ASSIST and the evidence bar went with it — so there is no such thing
// as a waived grant to distinguish from an earned one. The waiver block in
// rules.json is retired.
//
// What is still worth pinning is the GUARD that replaced it. A verdict cached
// from before the merge could still carry `overridden`/`waiver`, and if one
// ever reaches this renderer it must be SHOUTED, not quietly rendered as a
// normal state and not silently dropped. Silently dropping it would be the
// worse failure: the page would look healthy while describing a verdict that
// believes unattended execution is in force.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../live-status');

const BASE = {
  mode: 'eval',
  rules: { sizeCap: 4, tradesPerDay: 10, dailyLossTiers: { yellow: 150, red: 300, stop: 400 } },
  pnl: { value: 0, source: 'broker' },
  tradeCount: { value: 0 },
  position: 'FLAT',
  watchers: { tvConnected: true, rows: [] },
  recent: [],
};
const withAu = (a) => L.renderNowMarkdown(Object.assign({}, BASE, { autonomy: a }), 1758500000000);
const section = (md) => (md.split('## Control')[1] || '').split('## Watchers')[0];

const WAIVER = { playbook: 'C-ADX', grantedBy: 'anoop', grantedAt: '2026-09-23', reason: 'chosen' };

test('a STALE waiver in a cached verdict is shouted, not rendered as normal', () => {
  const s = section(withAu({
    mode: 'live', effectiveMode: 'live', allowed: true, overridden: true,
    waiver: WAIVER, armedBy: 'anoop', livePlaybooks: ['C-ADX'], perPlaybook: [],
  }));
  assert.match(s, /STALE WAIVER/, 'it must name the condition, not describe a live grant');
  assert.match(s, /C-ADX/, 'and name which playbook the stale verdict was about');
  assert.match(s, /retired/i, 'and say that CONTROL is gone');
  assert.match(s, /Restart/i, 'and say what to do about it');
  // It must NOT read like the old earned/waived CONTROL grant.
  assert.ok(!/EVIDENCE BAR WAIVED/.test(s),
    'that wording described an active grant and would now be a lie');
});

test('an ordinary ASSIST verdict carries no waiver wording at all', () => {
  const s = section(withAu({
    mode: 'assist', effectiveMode: 'assist', allowed: true,
    armedBy: 'anoop', livePlaybooks: ['C-ADX'], perPlaybook: [],
  }));
  assert.ok(!/WAIVER/i.test(s), 'the normal path must be clean of it');
  assert.match(s, /ASSIST/);
});

test('a verdict with overridden but NO waiver object does not throw or half-render', () => {
  // Defensive: the two fields were always written together, but this renderer
  // runs on a timer inside the process that also places orders, so a malformed
  // cached verdict must never be the thing that breaks the page.
  for (const au of [
    { mode: 'assist', effectiveMode: 'assist', allowed: true, overridden: true, waiver: null, perPlaybook: [] },
    { mode: 'assist', effectiveMode: 'assist', allowed: true, overridden: true, perPlaybook: [] },
    { mode: 'assist', effectiveMode: 'assist', allowed: true, overridden: false, waiver: WAIVER, perPlaybook: [] },
  ]) {
    assert.doesNotThrow(() => withAu(au));
    assert.ok(!/STALE WAIVER/.test(section(withAu(au))),
      'the guard needs BOTH fields — a half-set verdict is not a stale waiver');
  }
});
