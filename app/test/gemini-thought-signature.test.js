'use strict';
// 2026-11-03: the Gemini backup failed every tool turn with HTTP 400
// "Function call is missing a thought_signature". Gemini 3 returns a signature
// on each tool call and requires it back on the next request; the app rebuilt
// tool calls with id/name/arguments only, so the backup broke exactly when
// DeepSeek was down and Jessi needed her tools.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRequest } = require('../groq-agent')._debug;

const SIG = { google: { thought_signature: 'abc123' } };
const convo = (extra) => ({
  model: 'x', messages: [
    { role: 'user', content: 'balance?' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_balance', arguments: '{}' }, ...(extra ? { extra_content: extra } : {}) }] },
    { role: 'tool', tool_call_id: 'c1', content: '$25,960' },
  ],
});
const sent = (provider, payload) => JSON.parse(buildRequest(provider, 'k', payload).body);

test('a signature Gemini gave is sent back to Gemini unchanged', () => {
  const tc = sent('gemini', convo(SIG)).messages[1].tool_calls[0];
  assert.equal(tc.extra_content.google.thought_signature, 'abc123');
});

test('a tool call with no signature (made by DeepSeek before a fallback) gets Google\'s placeholder for Gemini', () => {
  const tc = sent('gemini', convo(null)).messages[1].tool_calls[0];
  assert.equal(tc.extra_content.google.thought_signature, 'skip_thought_signature_validator');
});

test('DeepSeek never receives the Gemini-only field', () => {
  const tc = sent('deepseek', convo(SIG)).messages[1].tool_calls[0];
  assert.equal(tc.extra_content, undefined);
  assert.equal(tc.function.name, 'get_balance');
});

test('the stream parser keeps extra_content on the tool call it rebuilds', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'groq-agent.js'), 'utf8');
  assert.match(src, /if \(tc\.extra_content\) toolCallsByIndex\[idx\]\.extra = tc\.extra_content;/);
  assert.match(src, /\.\.\.\(tc\.extra \? \{ extra_content: tc\.extra \} : \{\}\)/);
});

// 2026-11-03: a busy DeepSeek kept the connection open with keep-alives and no
// content; the 90s turn timer then failed the turn without trying Gemini.
test('a request with no real content in 25s moves to the next brain', () => {
  const ga = require('../groq-agent')._debug;
  assert.equal(ga.FIRST_CONTENT_MS, 25000);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'groq-agent.js'), 'utf8');
  assert.match(src, /stall = setTimeout\(\(\) => \{ const e = new Error\(/);
  // Empty data lines must NOT count: only content or a tool call stops the clock.
  assert.match(src, /if \(delta\.content \|\| delta\.tool_calls\) clearTimeout\(stall\);/);
  assert.doesNotMatch(src, /continue;\s*clearTimeout\(stall\);/);
  assert.match(src, /req\.on\('error', onFail\)/);
  assert.match(src, /if \(failed\) return; failed = true;/);
  // The busy message must not look transient, or it would retry the same busy model instead of moving on.
  assert.doesNotMatch('DeepSeek sent nothing for 25s (busy)', /socket hang up|ECONNRESET|EPIPE|ETIMEDOUT/i);
});

test('a busy vendor is skipped on all its model names, straight to the next vendor', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'groq-agent.js'), 'utf8');
  assert.match(src, /e\.stalled = true; req\.destroy\(e\);/);
  assert.match(src, /if \(e && e\.stalled\) \{\s*while \(chainIdx \+ 1 < chain\.length && chain\[chainIdx \+ 1\]\.provider === activeProvider\) chainIdx \+= 1;/);
});

// 2026-11-03 live screenshot: a busy DeepSeek (503) hopped to its other model
// name first, with two red FALLBACK notices, before Gemini answered.
test('an overloaded vendor (5xx) is skipped on all its model names too', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'groq-agent.js'), 'utf8');
  assert.match(src, /if \(res\.statusCode >= 500\) \{\s*while \(chainIdx \+ 1 < chain\.length && chain\[chainIdx \+ 1\]\.provider === activeProvider\) chainIdx \+= 1;/);
});

test('the chat shows one calm notice only when the vendor changes', () => {
  const chat = require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-chat.jsx'), 'utf8');
  assert.match(chat, /if\(vd\(from\)===vd\(to\)\)return;/);
  assert.match(chat, /is busy right now, so '\+vd\(to\)\+' \(backup\) is answering this one\./);
  assert.doesNotMatch(chat, /⚠ FALLBACK — /);
});
