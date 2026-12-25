'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../brains');

// 2026-11-03 10:30 UTC is a Tuesday off-peak hour; 07:00 UTC is peak.
const OFF = Date.UTC(2026, 10, 3, 10, 30);
const PEAK = Date.UTC(2026, 10, 3, 7, 0);

test('DeepSeek peak hours follow the published schedule', () => {
  assert.equal(b.isDeepSeekPeak(PEAK), true);
  assert.equal(b.isDeepSeekPeak(OFF), false);
  assert.equal(b.isDeepSeekPeak(Date.UTC(2026, 10, 7, 7, 0)), false); // Saturday
});

test('a DeepSeek call is priced on cache hits, misses and output', () => {
  const r = { provider: 'deepseek', ts: new Date(OFF).toISOString(), input_tokens: 10000, output_tokens: 200, cache_read_input_tokens: 4000 };
  // off-peak: 4000 hit at 0.003, 6000 miss at 0.15, 200 out at 0.60 (per 1M)
  const want = (4000 * 0.003 + 6000 * 0.15 + 200 * 0.6) / 1e6;
  assert.ok(Math.abs(b.callCostUsd(r) - want) < 1e-12);
});

test('peak hours cost twice as much', () => {
  const r = { provider: 'deepseek', input_tokens: 1e6, output_tokens: 0 };
  assert.ok(Math.abs(b.callCostUsd({ ...r, ts: new Date(PEAK).toISOString() }) - 2 * b.callCostUsd({ ...r, ts: new Date(OFF).toISOString() })) < 1e-9);
});

test('a Gemini call uses the Gemini price, and an unknown provider has no price', () => {
  assert.ok(Math.abs(b.callCostUsd({ provider: 'gemini', input_tokens: 1e6, output_tokens: 1e6 }) - 4.5) < 1e-9);
  assert.equal(b.callCostUsd({ provider: 'mystery', input_tokens: 5 }), null);
});

test('the summary totals the last 30 days by feature and provider', () => {
  const now = OFF;
  const recs = [
    { provider: 'deepseek', feature: 'chat', ts: new Date(now - 864e5).toISOString(), input_tokens: 1e6, output_tokens: 0 },
    { provider: 'deepseek', feature: 'loop', ts: new Date(now - 2 * 864e5).toISOString(), input_tokens: 1e6, output_tokens: 0 },
    { provider: 'deepseek', feature: 'chat', ts: new Date(now - 40 * 864e5).toISOString(), input_tokens: 1e6, output_tokens: 0 },
  ];
  const s = b.summarize(recs, now);
  assert.equal(s.calls, 2);
  assert.equal(s.inputTokens, 2e6);
  assert.equal(s.byFeature.chat.calls, 1);
  assert.equal(s.byFeature.loop.calls, 1);
  assert.ok(s.usd > 0);
  assert.ok(s.dailyUsd14 > 0);
});

test('runway is balance over daily spend, and warns at 7 days', () => {
  assert.equal(b.runwayDays(4.87, 0.5), 9);
  assert.equal(b.runwayDays(4.87, 0), null);
  assert.equal(b.runwayDays(null, 0.5), null);
  assert.equal(b.runwayWarn(7), true);
  assert.equal(b.runwayWarn(8), false);
  assert.equal(b.runwayWarn(null), false);
});

test('a key is never shown in full', () => {
  assert.equal(b.maskKey('sk-1234567890abcdef'), 'set (ends …cdef)');
  assert.equal(b.maskKey(''), 'not set');
  assert.equal(b.maskKey(null), 'not set');
});

test('a DeepSeek check reads the balance', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => JSON.stringify({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '4.87' }] }) });
  const r = await b.checkProvider('deepseek', 'k', fetchFn);
  assert.equal(r.ok, true);
  assert.equal(r.balanceUsd, 4.87);
});

test('a rejected key says so in plain words', async () => {
  const fetchFn = async () => ({ status: 401, text: async () => JSON.stringify({ error: { message: 'Authentication Fails' } }) });
  const r = await b.checkProvider('deepseek', 'bad', fetchFn);
  assert.equal(r.ok, false);
  assert.match(r.detail, /rejected/i);
});

test('a Gemini check lists models and has no balance', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => JSON.stringify({ models: [{}, {}] }) });
  const r = await b.checkProvider('gemini', 'k', fetchFn);
  assert.equal(r.ok, true);
  assert.equal(r.balanceUsd, null);
});

test('no key means no network call', async () => {
  let called = false;
  const r = await b.checkProvider('gemini', '', async () => { called = true; });
  assert.equal(called, false);
  assert.equal(r.ok, false);
  assert.match(r.detail, /no key/i);
});

// Server wiring, checked from the source text (the server is not importable in tests).
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('a new key is tested before it is saved', () => {
  const block = SRC.slice(SRC.indexOf("case 'brains-key-set':"), SRC.indexOf("case 'app-action-policy-set':"));
  assert.ok(block.indexOf('checkProvider') > 0);
  assert.ok(block.indexOf('checkProvider') < block.indexOf('saveConfig'), 'check must come before save');
  assert.match(block, /if \(!check\.ok\)[^\n]*return;/);
});

test('ending the session and switching account ask first by default', () => {
  assert.match(SRC, /APP_ACTION_DEFAULT_POLICY = Object\.freeze\(\{ end_session: 'ask', switch_account: 'ask' \}\)/);
  const fn = SRC.slice(SRC.indexOf('function runAppActionOnClient'), SRC.indexOf('function runAppActionOnClient') + 1500);
  assert.match(fn, /appActionLog\.push/);
  assert.match(fn, /ask \}\);/);
});

test('the Brains view never carries a full key', () => {
  const fn = SRC.slice(SRC.indexOf('function brainsView()'), SRC.indexOf('function brainsView()') + 2500);
  assert.doesNotMatch(fn, /key: cfg\.\w+ApiKey/);
  assert.match(fn, /maskKey\(cfg\.deepseekApiKey\)/);
});

test('the Gemini answer test leaves room for a thinking model to reply', async () => {
  let body = null;
  const fetchFn = async (url, opts) => { body = JSON.parse(opts.body); return { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }) }; };
  const r = await b.testGeminiAnswer('k', 'gemini-3.5-flash', fetchFn);
  assert.equal(r.ok, true);
  assert.ok(body.generationConfig.maxOutputTokens >= 64, 'a 5-token limit is spent on thinking');
});

test('an empty Gemini answer says why', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] }) });
  const r = await b.testGeminiAnswer('k', 'gemini-3.5-flash', fetchFn);
  assert.equal(r.ok, false);
  assert.match(r.detail, /MAX_TOKENS/);
});

test('the summary gives the average prompt size per feature (lean brain)', () => {
  const now = OFF;
  const recs = [
    { provider: 'deepseek', feature: 'chat', ts: new Date(now - 1000).toISOString(), input_tokens: 15000, output_tokens: 100 },
    { provider: 'deepseek', feature: 'chat', ts: new Date(now - 2000).toISOString(), input_tokens: 5000, output_tokens: 100 },
  ];
  assert.equal(b.summarize(recs, now).byFeature.chat.avgInput, 10000);
});

test('the server accepts only full or lean as the brain mode', () => {
  const block = SRC.slice(SRC.indexOf("case 'brains-mode-set':"), SRC.indexOf("case 'brains-mode-set':") + 600);
  assert.match(block, /=== 'lean' \? 'lean' : 'full'/);
});
