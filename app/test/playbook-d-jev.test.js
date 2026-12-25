'use strict';
// ── playbook-d-jev.test.js — Jev reads D, and can never act on it (2026-09-23)
// Anoop: "Use jev in D where possible as it takes decisions faster then normal
// LLD and has better decision making capabilities."
//
// This file pins the three things that decide whether that request was honoured
// correctly, none of which a passing detector test would catch:
//
//   1. IT IS ACTUALLY WIRED. 'setup_armed' has been a declared battery trigger
//      since the battery was written and was never fired. A trigger kind nobody
//      fires reads exactly like a feature that works.
//   2. IT IS BESIDE THE SIGNAL, NEVER IN FRONT OF IT. Jev answers in 771-1,629ms
//      (measured live); D's trigger is arithmetic costing microseconds. Jev in
//      the trigger path would make D slower by three orders of magnitude.
//   3. IT IS NOT AN ENFORCEMENT PATH. TYPESAFE_SPEC.md §3: Jev must not gate,
//      size, stop, block, or reach any guard. It writes a column.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const rules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
const battery = require('../typesafe-battery');

function body(fnName, nextMarker) {
  // Either form: batteryOnArm is async, batteryOnArmFire is not, and a helper
  // that only understood one of them failed on its own assumption rather than
  // on the code.
  let start = src.indexOf('async function ' + fnName + '(');
  if (start < 0) start = src.indexOf('function ' + fnName + '(');
  assert.ok(start > 0, fnName + ' is gone');
  const end = src.indexOf(nextMarker, start);
  assert.ok(end > start, 'could not find the end of ' + fnName);
  return src.slice(start, end);
}
function codeOnly(text) {
  return text.split('\n').map(function (l) {
    const i = l.indexOf('//');
    return i === -1 ? l : l.slice(0, i);
  }).join('\n');
}

test("'setup_armed' IS a declared battery trigger — the wiring has a legal kind to fire", () => {
  assert.ok(battery.TRIGGERS.includes('setup_armed'),
    'firing an undeclared trigger kind would be refused by shouldRun() and skipped silently');
});

test('batteryOnArm exists and fires on the armSetup choke point', () => {
  assert.ok(src.includes('async function batteryOnArm('), 'batteryOnArm is missing');
  assert.ok(src.includes('function batteryOnArmFire('), 'batteryOnArmFire is missing');
  const call = src.indexOf('batteryOnArmFire(fields, sid, now);');
  assert.ok(call > 0, 'the battery is never fired from armSetup — dead wiring');
  // The same choke point the router uses, for the same reason: every confirmed
  // setup passes through armSetup, so hooking here cannot miss a playbook.
  const router = src.indexOf('routerShadowOnArm(fields, sid, now);');
  assert.ok(Math.abs(call - router) < 400, 'it belongs beside the router hook, not in a monitor');
});

test('it fires the kind the battery declares, and names the setup', () => {
  const b = body('batteryOnArm', 'function batteryOnArmFire(');
  assert.ok(b.includes("kind: 'setup_armed'"), 'must fire the declared kind, not bar_close');
  assert.ok(b.includes('setupId:'), 'the row must carry the setupId so it can join to the outcome');
  assert.ok(b.includes('signalTs:'), 'and the ledger join key, or the measurement can never run');
});

test('the trigger is never bar_close — that would be ~92 calls a day of a silent market', () => {
  const b = detailBody();
  assert.ok(!b.includes("kind: 'bar_close'"),
    'a 15m timer asks the same seven questions of a market that has said nothing new');
});

function detailBody() { return body('batteryOnArm', 'function batteryOnArmFire('); }

test('it is FIRE-AND-FORGET and cannot disturb the live alert it annotates', () => {
  const f = body('batteryOnArmFire', '// ── #2: the confidence-band gate');
  assert.ok(f.includes('.catch('), 'an advisory read must swallow its own failure');
  assert.ok(f.includes('try {'), 'and must not throw into the arm path');
});

test('it can never place, size, stop or block anything — red line §3', () => {
  const b = codeOnly(detailBody() + body('batteryOnArmFire', '// ── #2: the confidence-band gate'));
  for (const banned of ['placeMarketOrder', 'handleTradeConfirm', 'sizeFreeze', 'oversizeGuard', 'checkTradeAllowed', 'decideTicket']) {
    assert.ok(!b.includes(banned), 'Jev must not reach ' + banned + ' — those stay deterministic');
  }
});

test('it does not gate on its own answer — no early return keyed to a Jev result', () => {
  const b = codeOnly(detailBody());
  // The only returns allowed are the two config refusals and the final pass-through.
  assert.ok(!/if\s*\(\s*result\s*&&[^)]*ok\s*===?\s*false/.test(b),
    'a refusal keyed to the model result would make Jev a gate');
});

// ── the shipped config ─────────────────────────────────────────────────────
test('the shipped rules.json switches it ON and scopes it to D', () => {
  const on = rules.typesafe.battery.onSetup;
  assert.ok(on, 'rules.json has no battery.onSetup block');
  assert.strictEqual(on.enabled, true, 'Anoop standing instruction: everything built ships ON');
  assert.deepStrictEqual(on.playbooks, ['D']);
});

test('the shipped config explains WHY it is paid for, and what it may not do', () => {
  const c = String((rules.typesafe.battery.onSetup || {})._comment || '');
  assert.ok(c.includes('0.025'), 'the measurement that justifies the call must be stated');
  assert.ok(c.toLowerCase().includes('no guard reads'), 'and the red line must be stated beside it');
});

test('the battery may not be asked at bar close by accident', () => {
  assert.strictEqual(rules.typesafe.battery.allowBarCloseTrigger, false,
    'the timer path stays off; the trigger is a condition, not a clock');
});
