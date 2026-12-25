// node --test test/cloud-ai.test.js
// Stage 1 (2026-11-29): on a cloud desk the plan's allowance through the relay is the only way to the model.
// A DeepSeek or Gemini key in that desk's config grants nothing. The owner's own app is unchanged.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cloudAi = require('../cloud-ai');
const providerChain = require('../provider-chain');
const meter = require('../coach-meter');
const GroqAgent = require('../groq-agent').constructor;

const KEYS = { deepseekApiKey: 'sk-own', geminiApiKey: 'g-own', traderName: 'x' };

test('cloud: a key in the config does not make AI available; only the plan does', () => {
  assert.equal(cloudAi.aiAvailable(KEYS, true, false), false);
  assert.equal(cloudAi.aiAvailable(KEYS, true, true), true);
  assert.equal(cloudAi.aiAvailable({}, true, true), true);
  assert.equal(cloudAi.aiAvailable(null, true, false), false);
});

test('local: exactly as before (own key unless switched off, or included replies)', () => {
  assert.equal(cloudAi.aiAvailable(KEYS, false, false), true);
  assert.equal(cloudAi.aiAvailable({ geminiApiKey: 'g' }, false, false), true);
  assert.equal(cloudAi.aiAvailable({ deepseekApiKey: 'k', disableDeepSeek: true }, false, false), false);
  assert.equal(cloudAi.aiAvailable({ deepseekApiKey: 'k', disableDeepSeek: true, geminiApiKey: 'g' }, false, false), true);
  assert.equal(cloudAi.aiAvailable({}, false, false), false);
  assert.equal(cloudAi.aiAvailable(null, false, false), false);
  assert.equal(cloudAi.aiAvailable({}, false, true), true);
});

test('cloud: the provider chain never sees the keys, so the relay is the primary', () => {
  const c = cloudAi.withoutOwnKeys(KEYS, true);
  assert.equal(c.deepseekApiKey, undefined);
  assert.equal(c.geminiApiKey, undefined);
  assert.equal(c.traderName, 'x', 'nothing else is removed');
  assert.equal(KEYS.deepseekApiKey, 'sk-own', 'the input is not changed');
  assert.equal(providerChain.primaryProviderModel(Object.assign({}, c, { coachRelay: true })).provider, 'relay');
  assert.deepEqual(cloudAi.withoutOwnKeys(null, true), {});
});

test('local: the config passes through untouched', () => {
  assert.equal(cloudAi.withoutOwnKeys(KEYS, false), KEYS);
  assert.equal(providerChain.primaryProviderModel(Object.assign({}, cloudAi.withoutOwnKeys(KEYS, false), { coachRelay: false })).provider, 'deepseek');
});

test('transport, relay only: a key is never held, whichever way it arrives', () => {
  const a = new GroqAgent();
  a.relayOnly = true;
  a.initDeepSeek('sk-own'); a.initGemini('g-own');
  assert.equal(a.isDeepSeekReady(), false);
  assert.equal(a.isGeminiReady(), false);
  assert.equal(a.keyFor('deepseek'), null);
  assert.equal(a.keyFor('gemini'), null);
});

test('transport, relay only: with no way to the model the error does not ask for a key', async () => {
  const a = new GroqAgent();
  a.relayOnly = true;
  a.initDeepSeek('sk-own');
  let err = null;
  await a.stream([{ role: 'user', content: 'hi' }], 'sys', [], { provider: 'deepseek', fallbackChain: [{ provider: 'gemini', model: 'm' }], onError: (m) => { err = m; } });
  assert.equal(err, cloudAi.NO_AI_CLOUD);
  assert.doesNotMatch(err, /key|Settings/i);
});

test('transport, the owner\'s app: keys are held as before and the no-key error is unchanged', async () => {
  const a = new GroqAgent();
  a.initDeepSeek(' sk-own '); a.initGemini('g-own');
  assert.equal(a.keyFor('deepseek'), 'sk-own');
  assert.equal(a.keyFor('gemini'), 'g-own');
  const b = new GroqAgent();
  let err = null;
  await b.stream([{ role: 'user', content: 'hi' }], 'sys', [], { provider: 'deepseek', onError: (m) => { err = m; } });
  assert.equal(err, 'DeepSeek API key not configured. Add a free key from platform.deepseek.com in Settings.');
});

test('the meter line at zero no longer offers an own key', () => {
  const out = meter.view({ live: true, tier: 'pro', month: '2026-11', limit: 100, used: 100, left: 0 }, null);
  assert.equal(out.level, 'out');
  assert.doesNotMatch(out.text, /key/i);
  assert.match(out.text, /reset on the 1st/);
});

test('the messages a cloud screen can be sent name no key', () => {
  assert.doesNotMatch(cloudAi.NO_AI_CLOUD, /key/i);
  assert.match(cloudAi.NO_OWN_KEY, /plan/);
});

// The wiring, read from the source (the server cannot be started inside a unit test).
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
test('server.js: the cloud flag reaches every place a key was read', () => {
  assert.match(SERVER, /return cloudAi\.aiAvailable\(loadConfig\(\), CLOUD_DESK, coach\.on\(\)\);/);
  assert.match(SERVER, /providerChain\.primaryProviderModel\(Object\.assign\(\{\}, cloudAi\.withoutOwnKeys\(loadConfig\(\), CLOUD_DESK\), \{ coachRelay: coach\.on\(\) \}\)\)/);
  assert.match(SERVER, /groqAgent\.initRelay\(mcpBridge\.aiRelay \|\| null\);\r?\n  groqAgent\.relayOnly = true;/);
  assert.doesNotMatch(SERVER, /\(cfg\.deepseekApiKey && !cfg\.disableDeepSeek\) \|\| cfg\.geminiApiKey/, 'the old key test is gone from server.js');
});

test('stage 1: a relay refusal is shown to a cloud trader as the no-AI sentence; the owner sees the text unchanged', () => {
  const raw = 'Included AI API error (429): coach unavailable: allowance_used';
  assert.equal(cloudAi.screenError(raw, true), cloudAi.NO_AI_CLOUD);
  assert.equal(cloudAi.screenError(raw, false), raw);
  assert.equal(cloudAi.screenError('DeepSeek API error (500): boom', true), 'DeepSeek API error (500): boom');
});

test('stage 1: cloud-only plan and meter wording never says coach or coaching', () => {
  const noAi = require('../no-ai-answers');
  const ga = require('../groq-agent')._debug;
  assert.equal(noAi.PLAN_NOTE, 'Jessi, your AI assistant, is in Pro. On Standard, every warning works and I answer from your own data.');
  assert.equal(ga.PROVIDER_LABEL.relay, 'Included AI');
  const pro = (left) => ({ live: true, tier: 'pro', limit: 5000000, used: 5000000 - left, left });
  for (const t of [meter.view(pro(5000000), null).text, meter.view(pro(0), null).text, meter.lowNotice(meter.view(pro(600000), null), '2026-11', null), noAi.PLAN_NOTE, ga.PROVIDER_LABEL.relay]) {
    assert.doesNotMatch(String(t), /coach/i, t);
  }
});
