'use strict';
// Plans by depth on the cloud desk (renderer/design/ui_kits/payoutpartner/plan-gate.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { planHas, tierOf, lockLine } = require('../renderer/design/ui_kits/payoutpartner/plan-gate.js');

const live = (tier) => ({ live: true, paid: true, tier });

test('unknown plan shows everything: local desk, old bridge, ended plan, odd tier', () => {
  for (const p of [null, undefined, {}, { live: true }, { live: false, tier: 'standard' }, live('gold')]) {
    assert.equal(planHas(p, 'pro'), true); assert.equal(planHas(p, 'elite'), true);
  }
});

test('Standard sees neither Pro nor Elite panels; Pro sees Pro; Elite and the trial see all', () => {
  assert.deepEqual([planHas(live('standard'), 'pro'), planHas(live('standard'), 'elite')], [false, false]);
  assert.deepEqual([planHas(live('pro'), 'pro'), planHas(live('pro'), 'elite')], [true, false]);
  assert.deepEqual([planHas(live('elite'), 'pro'), planHas(live('elite'), 'elite')], [true, true]);
  assert.deepEqual([planHas(live('trial'), 'pro'), planHas(live('trial'), 'elite')], [true, true]);
  assert.equal(tierOf(live('pro')), 'pro');
});

test('the label names the plan and links to plans', () => {
  assert.equal(lockLine('pro', 'Week review').text, 'Week review is in Pro.');
  assert.equal(lockLine('elite', 'Odds from your own days').text, 'Odds from your own days are in Elite.');
  assert.match(lockLine('pro', 'x').href, /payoutpartner\.co\/app\/#plan$/);
});

test('the desk page loads it before the screen code', () => {
  const html = fs.readFileSync(path.join(__dirname, '../renderer/design/ui_kits/payoutpartner/Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('src="plan-gate.js"') > -1 && html.indexOf('src="plan-gate.js"') < html.indexOf('src="live-data.js"'));
});

test('no guard or after-a-loss panel is ever wrapped (those are in every plan)', () => {
  const dir = path.join(__dirname, '../renderer/design/ui_kits/payoutpartner');
  const src = fs.readdirSync(dir).filter((f) => /\.jsx$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const wrapped = [...src.matchAll(/PPPlanLock need="(pro|elite)" what="([^"]+)"/g)].map((m) => m[2]);
  assert.ok(wrapped.length >= 6, 'the Pro and Elite panels are wrapped: ' + wrapped.join(' | '));
  for (const w of wrapped) assert.ok(!/guard|stop|warning|red day|scorecard|fees to recover|checklist|rulebook/i.test(w), w + ' must stay in Standard');
});
