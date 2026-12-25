'use strict';
// JI4: the desk's memory of its coaching allowance. Fails closed until a read succeeds; keeps the last good read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { create } = require('../coach-relay');

const pro = (used) => ({ live: true, tier: 'pro', month: '2026-11', limit: 5000000, used, left: Math.max(0, 5000000 - used) });
function make(reads) {
  const views = [], lows = []; let i = 0;
  const c = create({ readAllowance: async () => { const r = reads[Math.min(i++, reads.length - 1)]; if (r instanceof Error) throw r; return r; }, onView: (v) => views.push(v), onLow: (t) => lows.push(t) });
  return { c, views, lows };
}

test('before any read there is no included coaching', () => {
  const { c } = make([pro(0)]);
  assert.equal(c.on(), false);
  assert.deepEqual(c.view(), { included: false, level: 'none', replies: 0, text: '' });
});

test('a good read turns it on and shows the meter once, not on every identical read', async () => {
  const { c, views } = make([pro(0), pro(0)]);
  await c.refresh();
  assert.equal(c.on(), true);
  assert.equal(views.length, 1);
  assert.equal(views[0].text, 'Jessi: about 833 replies left this month');
  await c.refresh();
  assert.equal(views.length, 1, 'nothing changed, nothing sent');
});

test('a read after a coached turn measures what the turn cost, and the number follows', async () => {
  const { c, views } = make([pro(0), pro(12000)]);
  await c.refresh();
  await c.refresh({ afterTurn: true });
  assert.equal(c.view().replies, Math.floor(4988000 / 12000));
  assert.equal(views.length, 2);
});

test('a periodic read does not count as a turn', async () => {
  const { c } = make([pro(0), pro(90000)]);
  await c.refresh(); await c.refresh();
  assert.equal(c.view().replies, Math.floor(4910000 / 6000), 'still the default cost per reply');
});

test('a failed or empty read keeps the last good one: one dropped request does not switch the coach off', async () => {
  const { c, views } = make([pro(100), new Error('bridge down'), null, { result: 'failed' }, {}]);
  await c.refresh();
  for (let i = 0; i < 4; i++) await c.refresh();
  assert.equal(c.on(), true);
  assert.equal(views.length, 1);
});

test('a first read that fails leaves coaching off', async () => {
  const { c, views } = make([new Error('bridge down')]);
  await c.refresh();
  assert.equal(c.on(), false);
  assert.equal(views.length, 0);
});

test('the low line is said once; used up switches the relay off and says what to do', async () => {
  const { c, views, lows } = make([pro(0), pro(4400000), pro(4500000), pro(5000000)]);
  await c.refresh(); await c.refresh(); await c.refresh();
  assert.deepEqual(lows, ['About 100 AI replies left this month. They reset on the 1st.']);
  assert.equal(c.on(), true, 'low is still room');
  await c.refresh();
  assert.equal(c.on(), false);
  assert.equal(views[views.length - 1].text, 'AI replies reset on the 1st.');
});

test('a plan without coaching, or a plan that ended, is off with no meter', async () => {
  for (const a of [{ live: true, tier: 'standard', month: '2026-11', limit: 0, used: 0, left: 0 }, { live: false, tier: 'pro', month: '2026-11', limit: 5000000, used: 0, left: 5000000 }]) {
    const { c } = make([a]);
    await c.refresh();
    assert.equal(c.on(), false);
    assert.equal(c.view().included, false);
  }
});

test('two reads at once share one request', async () => {
  let calls = 0;
  const c = create({ readAllowance: async () => { calls++; await new Promise((r) => setImmediate(r)); return pro(0); } });
  await Promise.all([c.refresh(), c.refresh(), c.refresh()]);
  assert.equal(calls, 1);
});

test('the server wires it for a cloud desk only, and the chat falls back to the data answers on a relay refusal', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(s, /if \(CLOUD_DESK\) \{\s*groqAgent\.initRelay\(mcpBridge\.aiRelay \|\| null\);/);
  assert.match(s, /cloudAi\.aiAvailable\(loadConfig\(\), CLOUD_DESK, coach\.on\(\)\)/, 'aiAvailable counts included coaching (cloud-ai.js, stage 1)');
  assert.match(s, /coachRelay: coach\.on\(\)/, 'the primary model follows it');
  assert.match(s, /\/coach unavailable:\/\.test\(errMsg\)/, 'a refusal mid-turn is answered from the trader\'s data');
  assert.match(s, /c\.brainMode === undefined/, 'the lean brain is the default on a cloud desk, and an explicit choice still wins');
  assert.match(s, /send\(ws, \{ type: 'coach-allowance', view: coach\.view\(\) \}\)/, 'a browser that connects later still gets the meter');
});

// S2 (2026-11-29): habib22's desk read "about 803", then "about 1,300" after one reply, then "about 1,100".
// The divisor was the measured cost of a reply, and the first cheap turn replaced the cautious default outright.
test('the replies-left number never goes up within a month as replies are measured', async () => {
  const left = (l) => ({ live: true, tier: 'pro', month: '2026-11', limit: 5000000, used: 5000000 - l, left: l });
  const { c, views } = make([left(4820000), left(4816300), left(4810000), left(4790000), left(4790000)]);
  await c.refresh();                     // 4,820,000 / 6,000 = 803
  assert.equal(c.view().replies, 803);
  await c.refresh({ afterTurn: true });  // a 3,700-token turn: was 4,816,300 / 3,700 = 1,301
  await c.refresh({ afterTurn: true });  // a 6,300-token turn
  await c.refresh({ afterTurn: true });  // a 20,000-token turn
  await c.refresh();                     // a periodic read, nothing spent
  const shown = views.map((v) => v.replies);
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i] <= shown[i - 1], 'went up: ' + shown.join(' -> '));
  assert.ok(c.view().replies <= 803);
});

test('a new month, or a raised allowance, may show a larger number again', async () => {
  const a = (month, limit, used) => ({ live: true, tier: 'pro', month, limit, used, left: limit - used });
  const { c } = make([a('2026-11', 5000000, 4000000), a('2026-12', 5000000, 0), a('2026-12', 5000000, 4000000), a('2026-12', 10000000, 4000000)]);
  await c.refresh(); assert.equal(c.view().replies, 166);
  await c.refresh(); assert.equal(c.view().replies, 833, 'the 1st resets it');
  await c.refresh(); assert.equal(c.view().replies, 166);
  await c.refresh(); assert.equal(c.view().replies, 1000, 'the founder raised the limit');
});
