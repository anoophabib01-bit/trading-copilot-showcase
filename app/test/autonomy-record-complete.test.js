'use strict';
// ── autonomy-record-complete.test.js (2026-09-23) ──────────────────────────
// Anoop: "letting the app do execute trades is control mode and everything
// should be saved in it."
//
// Two things had to become true for that sentence, and this file pins both:
//   1. the record a promotion is judged on is EVERY folder, not shadow's alone
//      (otherwise switching to ASSIST silently freezes the CONTROL track record)
//   2. a row that exists twice counts ONCE (a duplicate order row in the live
//      file was inflating the C-ADX record from 3 resolved trades and PF 8.26
//      to 4 and 12.7 — the number the gate would have been promoted on)

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const store = require('../autonomy-store');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'autonomy-record-'));
}

// One order + its outcome in one mode folder.
function put(dir, mode, row, outcome) {
  fs.mkdirSync(path.join(dir, 'autonomy', mode), { recursive: true });
  fs.appendFileSync(path.join(dir, 'autonomy', mode, 'orders.jsonl'),
    JSON.stringify(Object.assign({ kind: 'machine-order' }, row)) + '\n');
  if (outcome) {
    fs.appendFileSync(path.join(dir, 'autonomy', mode, 'outcomes.jsonl'),
      JSON.stringify(Object.assign({ id: row.id }, outcome)) + '\n');
  }
}

const ROW = (id, playbook, risk, extra) => Object.assign({
  id: id, setupId: id, playbook: playbook, contracts: 2, riskUsd: risk, day: '2026-09-21',
}, extra || {});

test('an order in the ASSIST folder counts toward the CONTROL record', () => {
  const d = tmp();
  put(d, 'shadow', ROW('s1', 'C-ADX', 220), { netUsd: 400 });
  put(d, 'assist', ROW('a1', 'C-ADX', 248), { netUsd: -100 });
  const shadowOnly = store.evidence(d, 'shadow', 'C-ADX', null, { maxRiskUsd: 300 });
  const all = store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'C-ADX', null, { maxRiskUsd: 300 });
  assert.equal(shadowOnly.resolvedTrades, 1, 'the old behaviour saw one folder');
  assert.equal(all.resolvedTrades, 2, 'the complete record sees both');
  assert.deepEqual(all.byMode, { shadow: 1, assist: 1 }, 'and says where each came from');
});

test('a DUPLICATE row counts once — the bug the live file actually had', () => {
  const d = tmp();
  const row = ROW('dup', 'C-ADX', 258);
  put(d, 'shadow', row, { netUsd: 508.2 });
  put(d, 'shadow', row, { netUsd: 508.2 });   // the same setup recorded twice
  const e = store.evidence(d, 'shadow', 'C-ADX', null, { maxRiskUsd: 300 });
  assert.equal(e.resolvedTrades, 1, 'one setup is one trade, however many rows it left');
  assert.equal(e.netUsd, 508.2, 'and its P&L is counted once');
});

test('duplicates ACROSS folders also count once', () => {
  const d = tmp();
  const row = ROW('x', 'B', 100);
  put(d, 'shadow', row, { netUsd: 50 });
  put(d, 'assist', row, { netUsd: 50 });
  const e = store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'B', null, { maxRiskUsd: 300 });
  assert.equal(e.resolvedTrades, 1, 'the same order id seen twice is one trade');
});

test('ANONYMOUS rows are NOT collapsed — absence of an id is not evidence of a duplicate', () => {
  // The first version of the dedupe keyed on setupId|contracts|day unconditionally,
  // which for a row carrying NEITHER an id nor a setupId is the string 'k:||' —
  // identical for every anonymous row in the file, so a four-row fixture collapsed
  // to one trade. Caught by autonomy-store.test.js's own equity-path test.
  const d = tmp();
  fs.mkdirSync(path.join(d, 'autonomy', 'shadow'), { recursive: true });
  const rows = [{ playbook: 'B', contracts: 2, day: '2026-09-21', riskUsd: 100, resolved: true, netUsd: 100 },
                { playbook: 'B', contracts: 2, day: '2026-09-21', riskUsd: 100, resolved: true, netUsd: -50 }];
  for (const row of rows) {
    fs.appendFileSync(path.join(d, 'autonomy', 'shadow', 'orders.jsonl'),
      JSON.stringify(Object.assign({ kind: 'machine-order' }, row)) + '\n');
  }
  assert.equal(store.evidence(d, 'shadow', 'B', null, { maxRiskUsd: 300 }).resolvedTrades, 2,
    'two rows we cannot prove are the same order must both count');
});

test('rows with no id fall back to setupId|contracts|day for the dedupe key', () => {
  const d = tmp();
  put(d, 'shadow', { setupId: 'S', playbook: 'B', contracts: 2, riskUsd: 90, day: '2026-09-21' }, { netUsd: 10 });
  put(d, 'shadow', { setupId: 'S', playbook: 'B', contracts: 2, riskUsd: 90, day: '2026-09-21' }, { netUsd: 10 });
  // Outcomes are joined by id, and these rows have none — so nothing resolves.
  const e = store.evidence(d, 'shadow', 'B', null, { maxRiskUsd: 300 });
  assert.equal(e.resolvedTrades, 0, 'an order with no id cannot be joined to its outcome and must not be counted as resolved');
});

test('the cap still excludes rows above it, in every folder', () => {
  const d = tmp();
  put(d, 'shadow', ROW('ok', 'C-ADX', 300), { netUsd: 10 });
  put(d, 'assist', ROW('over', 'C-ADX', 301), { netUsd: 999 });
  const e = store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'C-ADX', null, { maxRiskUsd: 300 });
  assert.equal(e.resolvedTrades, 1, 'one row over the cap must not reach a promotion');
  assert.equal(e.netUsd, 10);
});

test('a row with UNKNOWN risk is excluded when a cap is applied', () => {
  const d = tmp();
  put(d, 'shadow', { id: 'n', setupId: 'n', playbook: 'B', contracts: 2, day: '2026-09-21' }, { netUsd: 10 });
  assert.equal(store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'B', null, { maxRiskUsd: 300 }).resolvedTrades, 0,
    'Number(null) is 0 and 0 passes every cap — a row with no risk figure must not count as the safest trade in the file');
});

test('blocked rows never count, in any folder', () => {
  const d = tmp();
  put(d, 'assist', ROW('b1', 'B', 900, { blocked: 'risk-too-big' }), { netUsd: -500 });
  assert.equal(store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'B', null, { maxRiskUsd: 300 }).resolvedTrades, 0);
});

test('an order with no outcome is not a resolved trade', () => {
  const d = tmp();
  put(d, 'control', ROW('pending', 'C-ADX', 200), null);
  assert.equal(store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'C-ADX', null, { maxRiskUsd: 300 }).resolvedTrades, 0,
    'a pending order must not dilute the profit factor toward 1.0');
});

test('a missing folder is empty, not an error', () => {
  const d = tmp();
  assert.equal(store.evidenceAcrossModes(d, store.RECORDING_FOLDERS, 'B', null, {}).resolvedTrades, 0);
});

test('RECORDING_FOLDERS covers every mode that can write a machine order', () => {
  assert.deepEqual(store.RECORDING_FOLDERS.slice(), ['shadow', 'assist', 'control']);
  // and it must be frozen, so a caller cannot push a fourth folder in at runtime
  assert.ok(Object.isFrozen(store.RECORDING_FOLDERS));
});

test('the single-mode reader and the cross-mode reader agree on one folder', () => {
  const d = tmp();
  put(d, 'shadow', ROW('p', 'A', 275), { netUsd: 240.2 });
  put(d, 'shadow', ROW('q', 'A', 100), { netUsd: -50 });
  const a = store.evidence(d, 'shadow', 'A', null, { maxRiskUsd: 300 });
  const b = store.evidenceAcrossModes(d, ['shadow'], 'A', null, { maxRiskUsd: 300 });
  assert.equal(a.resolvedTrades, b.resolvedTrades);
  assert.equal(a.netUsd, b.netUsd);
  assert.equal(a.profitFactor, b.profitFactor);
});
