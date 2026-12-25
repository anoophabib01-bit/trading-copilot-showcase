// node --test test/broker-stale-flag.test.js
// The overnight live soak (2026-11-19/20) cut each desk's feed 18 times, 9 per platform. Every time, the desk
// correctly set nt8.trusted = false within 3-6 seconds and named the right platform. But the broker block it
// serves alongside said nothing: `source` still read 'broker' and there was no freshness field at all, so a
// reader looking only at `state.broker` saw a normal-looking balance that was in fact minutes old and frozen.
//
// The desk's own screen reads nt8.trusted, so the trader was always warned. The exposure is every OTHER reader of
// the same state — the web app, the admin Fleet view, anything built later — and for a prop-firm account a
// silently stale balance is the worst number to be wrong about.
//
// `source` is deliberately NOT changed: it says WHERE the figure came from, and it did come from the broker. It
// is old, not fabricated. Freshness is a separate question and now has its own field, so no existing reader that
// switches on source === 'broker' changes behaviour.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPpState } = require('../pp-state');

const slotCfg = { acctSlots: [{ id: 's1', name: 'Sim101', size: '100K', stage: 'EVAL', brokerAccount: 'Sim101' }], activeSlotId: 's1', mode: 'eval' };
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp-stale-'));
const build = (nt8) => buildPpState(dir(), slotCfg, { brokerBalance: 102946, brokerBalanceAt: Date.now(), rules: {}, mode: 'eval', nt8 });

test('a desk that has lost its platform says so on the broker block', () => {
  // Exactly what the soak saw during a feed cut: trusted false, a problem naming the platform.
  const st = build({ enabled: true, mode: 'nt8', trusted: false, problem: "Can't reach NinjaTrader." });
  assert.equal(st.broker.stale, true, 'the balance is frozen and must be marked stale');
  assert.equal(st.broker.balance, 102946, 'the last known figure is still served — stale is not the same as unknown');
  assert.equal(st.broker.source, 'broker', 'source is provenance, not freshness: it really did come from the broker');
});

test('a connected desk is not marked stale', () => {
  const st = build({ enabled: true, mode: 'nt8', trusted: true, problem: null });
  assert.equal(st.broker.stale, false);
});

test('stale is a real boolean whenever the desk can judge it, so `=== true` and `=== false` both work', () => {
  for (const trusted of [true, false]) {
    const st = build({ enabled: true, mode: 'nt8', trusted, problem: null });
    assert.equal(typeof st.broker.stale, 'boolean', 'trusted=' + trusted);
  }
});

test('with no platform trust signal at all, the field is absent rather than a guess', () => {
  // The TradingView backup path has no nt8 trust to read. Claiming "fresh" there would be inventing a fact, and
  // claiming "stale" would alarm a working desk. Absent is the honest answer, and is what readers saw before.
  const off = build({ enabled: false });
  assert.equal('stale' in off.broker, false);
  const none = buildPpState(dir(), slotCfg, { brokerBalance: 102946, rules: {}, mode: 'eval' });
  assert.equal('stale' in none.broker, false);
});

test('the equity field still rides alongside, and stale applies to the pair', () => {
  // Forex serves balance and equity together; a cut freezes both, so one flag covers the block.
  const st = buildPpState(dir(), slotCfg, {
    brokerBalance: 98308.48, brokerEquity: 97926.71, rules: {}, mode: 'eval',
    nt8: { enabled: true, mode: 'nt8', trusted: false, problem: "Can't reach MetaTrader 5." },
  });
  assert.equal(st.broker.equity, 97926.71);
  assert.equal(st.broker.stale, true);
});
