'use strict';
// JI4: the trader sees replies left, never tokens.
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../coach-meter');

const pro = (used) => ({ live: true, tier: 'pro', month: '2026-11', limit: 5000000, used, left: Math.max(0, 5000000 - used) });

test('a fresh Pro desk shows a cautious number of replies, in plain words', () => {
  const v = m.view(pro(0), null);
  assert.deepEqual({ included: v.included, level: v.level, replies: v.replies }, { included: true, level: 'ok', replies: 833 });
  assert.equal(v.text, 'Jessi: about 833 replies left this month');
  assert.doesNotMatch(v.text, /token/i);
});

test('the desk measures what a reply costs and the number follows', () => {
  let s = m.measure(null, 0, 2000);
  assert.deepEqual(s, { avg: 2000, n: 1 }, 'the first real turn replaces the default outright');
  s = m.measure(s, 2000, 5000);
  assert.deepEqual(s, { avg: 2300, n: 2 }, 'later turns move it gradually: 2000*0.7 + 3000*0.3');
  assert.equal(m.view(pro(5000), s).replies, Math.floor(4995000 / m.DEFAULT_PER_REPLY), 'a cheap measured reply never raises the count past the cautious default');
  assert.equal(m.view(pro(5000), { avg: 10000, n: 5 }).replies, Math.floor(4995000 / 10000), 'a dearer measured reply lowers it');
  assert.equal(m.view(pro(5000), { avg: 10000, n: 5 }, 300).replies, 300, 'never above what was already shown');
});

test('a read that did not move, went backwards or jumped is not counted as a turn', () => {
  const s = { avg: 2000, n: 3 };
  assert.deepEqual(m.measure(s, 5000, 5000), s);
  assert.deepEqual(m.measure(s, 5000, 4000), s, 'a new month resets the ledger');
  assert.deepEqual(m.measure(s, 5000, 5000 + 400001), s);
  assert.deepEqual(m.measure(s, null, undefined), s);
  assert.equal(m.measure(undefined, 1, 'x').avg, m.DEFAULT_PER_REPLY);
});

test('low at a fifth left, out at zero, and the line at zero says what to do', () => {
  assert.equal(m.view(pro(3999999), null).level, 'ok');
  assert.equal(m.view(pro(4000000), null).level, 'low');
  const out = m.view(pro(5000000), null);
  assert.deepEqual({ level: out.level, replies: out.replies }, { level: 'out', replies: 0 });
  assert.equal(out.text, 'AI replies reset on the 1st.');
  assert.equal(m.view(pro(4999999), null).text, 'Jessi: about 1 reply left this month', 'never "0 replies" while there is room');
});

test('no meter when coaching is not part of the plan, the plan ended, or nothing was read', () => {
  for (const a of [null, undefined, { live: false, limit: 5000000, used: 0, left: 5000000 }, { live: true, limit: 0, used: 0, left: 0 }, { live: true, limit: 5000000 }, {}]) {
    assert.deepEqual(m.view(a, null), { included: false, level: 'none', replies: 0, text: '' }, JSON.stringify(a));
    assert.equal(m.hasRoom(a), false);
  }
});

test('the relay is asked only while there is room', () => {
  assert.equal(m.hasRoom(pro(0)), true);
  assert.equal(m.hasRoom(pro(4500000)), true, 'low is still room');
  assert.equal(m.hasRoom(pro(5000000)), false);
});

test('the low line is said once a month', () => {
  const low = m.view(pro(4400000), null);
  assert.equal(m.lowNotice(low, '2026-11', null), 'About 100 AI replies left this month. They reset on the 1st.');
  assert.equal(m.lowNotice(low, '2026-11', '2026-11'), null, 'already said this month');
  assert.equal(m.lowNotice(low, '2026-12', '2026-11'), 'About 100 AI replies left this month. They reset on the 1st.');
  assert.equal(m.lowNotice(m.view(pro(0), null), '2026-11', null), null, 'not low');
  assert.equal(m.lowNotice(m.view(pro(5000000), null), '2026-11', null), null, 'out has its own line');
});
