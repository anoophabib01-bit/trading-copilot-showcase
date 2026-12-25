'use strict';
// The cloud desk's "Plan ended" banner wording (renderer/design/ui_kits/payoutpartner/plan-banner.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { planNotice, PLANS_URL } = require('../renderer/design/ui_kits/payoutpartner/plan-banner.js');

test('plan banner: nothing while live, or when the plan state is unknown', () => {
  assert.equal(planNotice(null), null);
  assert.equal(planNotice(undefined), null);
  assert.equal(planNotice({ live: true, paid: true, plan: 'monthly' }), null);
  assert.equal(planNotice({ live: true, paid: false, plan: null }), null);
  assert.equal(planNotice({}), null); // no live flag: unknown, never a false alarm
});

test('plan banner: a lapsed paid plan says Plan ended, a finished trial says Trial ended, both link to plans', () => {
  const p = planNotice({ live: false, paid: false, plan: 'monthly', reason: null });
  assert.equal(p.head, 'Plan ended');
  assert.equal(p.link, 'See plans');
  assert.equal(p.href, PLANS_URL);
  assert.equal(PLANS_URL, 'https://www.payoutpartner.co/app/#plan');
  assert.equal(planNotice({ live: false, paid: false, plan: null, reason: null }).head, 'Trial ended');
  assert.equal(planNotice({ live: false, plan: null, reason: 'trial_used_on_this_pc' }).head, 'This PC already used a free trial');
});
