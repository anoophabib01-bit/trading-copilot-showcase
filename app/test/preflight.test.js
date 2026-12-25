'use strict';
// The pre-flight answers checks from facts and keeps the old score rule. These pin
// that: same tiers for the same inputs, honest facts, and Stops left is real.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const SRC = fs.readFileSync(path.join(KIT, 'v3-daily.jsx'), 'utf8');
const logic = require('../renderer/checklist-logic.js');
const C = new Function(SRC.slice(SRC.indexOf('const PP_CK_ITEMS'), SRC.indexOf('function CkTicks')) +
  '\nreturn { PP_CK_ITEMS, ppCkReadiness, ppPreflightAuto, ppPreflightFw, ppPreflightMissing, PP_PF_BIAS };')();
const facts = { mech: { ok: true, aligned: true }, blackout: false, dayStop: 500, sizeCap: 4, flat: true, twoLosses: false };
const b = { feel: 'OK', bias: 'Long', pb: 'A · 15M engulf', levels: 'PDH 28910', loop: 'One trade' };

test('facts tick only what is true', () => {
  const t = C.ppPreflightAuto(b, facts);
  assert.deepStrictEqual(Object.values(t).every(Boolean), true);
  const off = C.ppPreflightAuto({ ...b, bias: C.PP_PF_BIAS.Wait, levels: '' }, { ...facts, mech: null, blackout: true, twoLosses: true, flat: false, dayStop: 0 });
  // 2026-11-20: the news item is information (always ticked); every other fact still ticks only when true.
  assert.strictEqual(off['risk.news'], true);
  assert.ok(Object.entries(off).filter(([k]) => k !== 'risk.news').every(([, v]) => v === false));
});

test('the morning alone cannot reach GO; the setup checks are needed', () => {
  const ticks = C.ppPreflightAuto(b, facts);
  const fw = C.ppPreflightFw(b, ticks, facts);
  assert.notStrictEqual(C.ppCkReadiness({ ...b, ticks, fw }, logic).tier, 'GO');
  const all = { ...ticks };
  C.PP_CK_ITEMS.entry.forEach(([id]) => { all['entry.' + id] = true; });
  assert.strictEqual(C.ppCkReadiness({ ...b, ticks: all, fw: C.ppPreflightFw(b, all, facts) }, logic).tier, 'GO');
});

test('same ticks give the same score as the old checklist', () => {
  const ticks = {};
  ['htf', 'entry', 'risk'].forEach((s) => C.PP_CK_ITEMS[s].forEach(([id]) => { ticks[s + '.' + id] = true; }));
  const fw = [1, 1, 1, 1, 1];
  assert.deepStrictEqual(C.ppCkReadiness({ pb: b.pb, ticks, fw }, logic), logic.ckScore({ selPb: 1, htfDone: 3, structDone: 3, riskDone: 4, riskTotal: 4, fwDone: 5, blackout: false }));
});

test('a news window is not a NO-GO; a missing risk fact still is', () => {
  const ticks = C.ppPreflightAuto(b, { ...facts, blackout: true });
  assert.notStrictEqual(C.ppCkReadiness({ ...b, ticks, fw: C.ppPreflightFw(b, ticks, facts) }, logic, true).tier, 'NO-GO');
  const t2 = C.ppPreflightAuto(b, { ...facts, twoLosses: true });
  assert.strictEqual(C.ppCkReadiness({ ...b, ticks: t2, fw: C.ppPreflightFw(b, t2, facts) }, logic).tier, 'NO-GO');
});

test('the five questions are what Start session waits for', () => {
  assert.deepStrictEqual(C.ppPreflightMissing({}), ['How you feel', 'Your bias', 'Playbook', 'Key level', 'Hold today']);
  assert.deepStrictEqual(C.ppPreflightMissing(b), []);
});

test('the live checklist is the pre-flight, and nothing is locked', () => {
  const tabs = fs.readFileSync(path.join(KIT, 'v2-tabs.jsx'), 'utf8');
  assert.match(tabs, /if\(window\.PP_LIVE\)return <div data-tour="checklist"><PPPreflight /);
  assert.match(tabs, /<Fold title="Before this trade" sub="Setup checks, then your size"><PPBeforeTrade /);
  assert.match(SRC, /A reminder, not a lock\./);
  assert.match(SRC, /window\.PPLiveAct\.ckDone\(/, 'the server still hears the checklist is done');
});

test('Stops left is calculated, not a dash', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'pp-state.js'), 'utf8');
  assert.ok(!s.includes("stopsLeft: '—',"));
  assert.match(s, /Math\.floor\(\(dayStop - Math\.max\(0, -todayState\.pnl\)\) \/ rules\.perTradeMaxLoss\)/);
});

test('both panels share one copy of today, so neither overwrites the other', () => {
  assert.match(SRC, /const ppCkStore=\{hist:undefined/);
  assert.match(SRC, /const save=next=>\{ppCkStore\.hist=\{\.\.\.\(ppCkStore\.hist\|\|\{\}\),\[iso\]:next\}/);
  assert.ok(!/function ppUseCkToday[\s\S]{0,200}React\.useState\(null\)/.test(SRC), 'no private copy per panel');
});
