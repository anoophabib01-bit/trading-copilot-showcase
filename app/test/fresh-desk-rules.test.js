// node --test test/fresh-desk-rules.test.js
// "Every user starts fresh" (Anoop, 2026-11-17): a new cloud desk, futures or forex, must not inherit the owner's
// personal rules. The live forex smoke test showed why: all 11 FTMO trades were flagged "outside your session window"
// against the owner's own London/NY IST windows. The windows stay (PO3, Asia/London ranges and the day cut read them
// as market structure); trading only inside them is a personal rule, off on a fresh desk until the trader sets it.
// The owner's own app has no windowRule key, so it keeps today's behaviour.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dayRollup = require('../core/day-rollup');
const goGate = require('../core/go-gate');

const WINDOWS = [{ name: 'London', startMin: 810, endMin: 900 }];
const at = (istMin) => Date.UTC(2026, 10, 17, 0, 0) - 330 * 60000 + istMin * 60000;
const trade = (istMin) => ({ entryMs: at(istMin), exitMs: at(istMin) + 60000, entryMin: istMin, holdSec: 60, size: 1, pnl: -10 });

test('windowRule false: no trade is graded out-of-window', () => {
  const g = dayRollup.gradeTrades([trade(600)], { sessionWindowsIST: WINDOWS, windowRule: false, sizeCapCsv: 3 });
  assert.ok(!g[0].flags.includes('out-of-window'));
});

test('windowRule unset (the owner): unchanged, a trade outside the window is flagged', () => {
  const g = dayRollup.gradeTrades([trade(600)], { sessionWindowsIST: WINDOWS, sizeCapCsv: 3 });
  assert.ok(g[0].flags.includes('out-of-window'));
});

test('GO/NO-GO: no "Outside session window" when the rule is off; unchanged when unset', () => {
  const now = Date.now();
  const base = { now, istMinutes: 600, windows: WINDOWS, guards: [], today: { pnl: 0, n: 0 }, tvConnected: true,
    checklistDone: true, mech: { ok: true, receivedAt: now, aligned: true } };
  assert.equal(goGate.evaluate({ ...base, windowRule: false }).level, 'go');
  assert.deepEqual(goGate.evaluate(base).reasons, ['Outside session window']);
});

test('the server hands windowRule to every grading and to GO/NO-GO', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal((src.match(/windowRule: rules\.windowRule/g) || []).length, 3);
});

test('both starter rulebooks start fresh: no window rule, no one-instrument rule', () => {
  for (const f of ['rules.starter.json', 'rules.starter.forex.json']) {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'desk', f), 'utf8'));
    assert.equal(r.windowRule, false, f);
    assert.equal(r.oneInstrumentPerDay, false, f);
  }
});
