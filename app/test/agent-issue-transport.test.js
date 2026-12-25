'use strict';
// The transport really calls the issue sink (2026-11-20). test/agent-issues.test.js covers the pure half; this one
// runs groq-agent.stream itself with the network stubbed, because "the founder is told" must hold for the real
// code path of every agent, not only for a helper.
const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('https');
const { EventEmitter } = require('events');
const agent = require('../groq-agent');

// Replaces https.request for one test: `responder(options)` answers { status, body, headers }.
function stubNetwork(responder) {
  const orig = https.request;
  https.request = (options, cb) => {
    const req = new EventEmitter();
    req.write = () => {}; req.setTimeout = () => req; req.destroy = () => {};
    req.end = () => {
      const r = responder(options);
      const res = new EventEmitter();
      res.statusCode = r.status; res.headers = r.headers || {}; res.setEncoding = () => {}; res.resume = () => {};
      setImmediate(() => { cb(res); setImmediate(() => { if (r.body) res.emit('data', Buffer.from(r.body)); res.emit('end'); }); });
    };
    return req;
  };
  return () => { https.request = orig; };
}
const SSE_OK = 'data: {"choices":[{"delta":{"content":"You are flat."},"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":4}}\n\ndata: [DONE]\n\n';

function run(opts) {
  return new Promise((resolve) => {
    const out = { issues: [], errors: [], fallbacks: [], text: null };
    agent.issueSink = (i) => out.issues.push(i);
    agent.stream([{ role: 'user', content: 'Am I flat?' }], 'You are a coach.', null, Object.assign({
      onDone: (t) => { out.text = t; resolve(out); },
      onError: (m) => { out.errors.push(m); resolve(out); },
      onFallback: (from, to, why) => out.fallbacks.push({ from, to, why }),
    }, opts));
  });
}
function withKeys(deepseek, gemini, fn) {
  const saved = { d: agent.deepSeekApiKey, g: agent.geminiApiKey, sink: agent.issueSink };
  agent.initDeepSeek(deepseek); agent.initGemini(gemini);
  return fn().finally(() => { agent.initDeepSeek(saved.d || ''); agent.initGemini(saved.g || ''); agent.issueSink = saved.sink; });
}

test('a turn that fails outright reaches the sink as a failure of the right agent, and the caller still hears it', () => withKeys('sk-test', '', async () => {
  const restore = stubNetwork(() => ({ status: 401, body: '{"error":{"message":"Authentication Fails"}}', headers: { 'content-type': 'application/json' } }));
  try {
    const out = await run({ feature: 'post-session', provider: 'deepseek', model: 'deepseek-flash' });
    assert.equal(out.errors.length, 1, 'the caller\'s own onError still fires');
    assert.equal(out.issues.length, 1, JSON.stringify(out));
    assert.equal(out.issues[0].agent, 'analyst');
    assert.equal(out.issues[0].kind, 'failed');
    assert.equal(out.issues[0].context.feature, 'post-session');
    assert.ok(out.issues[0].detail.length > 0 && out.issues[0].detail.length <= 300);
    assert.ok(!out.issues[0].detail.includes('Am I flat'), 'nothing the trader typed');
  } finally { restore(); }
}));

test('a fallback to the backup model reaches the sink, and the turn still completes', () => withKeys('sk-test', 'gm-test', async () => {
  const restore = stubNetwork((o) => (/deepseek/.test(o.hostname || o.host || '')
    ? { status: 503, body: '{"error":{"message":"Service Unavailable"}}', headers: { 'content-type': 'application/json' } }
    : { status: 200, body: SSE_OK, headers: { 'content-type': 'text/event-stream' } }));
  try {
    const out = await run({ feature: 'loop', provider: 'deepseek', model: 'deepseek-flash', fallbackChain: [{ provider: 'gemini', model: 'gemini-3.5-flash' }] });
    assert.equal(out.text, 'You are flat.', JSON.stringify(out));
    assert.equal(out.fallbacks.length, 1, 'the caller\'s own onFallback still fires');
    const fb = out.issues.filter((i) => i.kind === 'fallback');
    assert.equal(fb.length, 1, JSON.stringify(out.issues));
    assert.equal(fb[0].agent, 'loop');
    assert.match(fb[0].context.to, /gemini/i);
  } finally { restore(); }
}));

test('a cancelled turn tells nobody, and with no sink installed nothing changes', () => withKeys('sk-test', '', async () => {
  const ctrl = new AbortController(); ctrl.abort();
  const out = await run({ feature: 'jessi-tools', provider: 'deepseek', model: 'deepseek-flash', signal: ctrl.signal });
  assert.equal(out.errors[0], 'Cancelled.');
  assert.deepEqual(out.issues, []);
  const restore = stubNetwork(() => ({ status: 401, body: '{"error":{"message":"Authentication Fails"}}', headers: {} }));
  try {
    const quiet = await new Promise((resolve) => { agent.issueSink = null; agent.stream([{ role: 'user', content: 'x' }], 's', null, { feature: 'chat', provider: 'deepseek', model: 'deepseek-flash', onError: (m) => resolve(m), onDone: () => resolve(null) }); });
    assert.ok(quiet, 'the error still reaches the caller with no sink');
  } finally { restore(); }
}));

test('a sink that throws cannot break the turn', () => withKeys('sk-test', '', async () => {
  const restore = stubNetwork(() => ({ status: 401, body: '{"error":{"message":"Authentication Fails"}}', headers: {} }));
  try {
    const msg = await new Promise((resolve) => { agent.issueSink = () => { throw new Error('sink broke'); }; agent.stream([{ role: 'user', content: 'x' }], 's', null, { feature: 'chat', provider: 'deepseek', model: 'deepseek-flash', onError: (m) => resolve(m), onDone: () => resolve(null) }); });
    assert.ok(msg, 'the caller still got its error');
  } finally { restore(); }
}));
