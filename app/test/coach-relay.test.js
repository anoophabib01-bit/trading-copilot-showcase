'use strict';
// JI4: a cloud desk whose plan includes coaching answers through the relay, with no AI key on the desk.
// The desk's own bridge (127.0.0.1) forwards to the cloud relay, which holds the model key and counts tokens.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const https = require('https');
const { EventEmitter } = require('events');
const agent = require('../groq-agent');
const chain = require('../provider-chain');
const agentIssues = require('../agent-issues');

function stub(mod, responder, seen) {
  const orig = mod.request;
  mod.request = (options, cb) => {
    const req = new EventEmitter(); let body = '';
    req.write = (c) => { body += c; }; req.setTimeout = () => req; req.destroy = () => {};
    req.end = (c) => {
      if (c) body += c;
      seen.push({ options, body });
      const r = responder(options);
      const res = new EventEmitter();
      res.statusCode = r.status; res.headers = r.headers || {}; res.setEncoding = () => {}; res.resume = () => {};
      setImmediate(() => { cb(res); setImmediate(() => { if (r.body) res.emit('data', Buffer.from(r.body)); res.emit('end'); }); });
    };
    return req;
  };
  return () => { mod.request = orig; };
}
const SSE_OK = 'data: {"choices":[{"delta":{"content":"You are flat."},"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2500,"prompt_cache_hit_tokens":2000,"completion_tokens":4}}\n\ndata: [DONE]\n\n';

function run(opts) {
  return new Promise((resolve) => {
    const out = { issues: [], errors: [], text: null, by: null, fallbacks: 0 };
    agent.issueSink = (i) => out.issues.push(i);
    agent.stream([{ role: 'user', content: 'Am I flat?' }], 'You are a coach.', null, Object.assign({
      onDone: (t, by) => { out.text = t; out.by = by; resolve(out); },
      onError: (m) => { out.errors.push(m); resolve(out); },
      onFallback: () => { out.fallbacks++; },
    }, opts));
  });
}
function withState(relay, deepseek, gemini, fn) {
  const saved = { d: agent.deepSeekApiKey, g: agent.geminiApiKey, r: agent.relay, sink: agent.issueSink };
  agent.initDeepSeek(deepseek); agent.initGemini(gemini); agent.initRelay(relay);
  return fn().finally(() => { agent.initDeepSeek(saved.d || ''); agent.initGemini(saved.g || ''); agent.initRelay(saved.r); agent.issueSink = saved.sink; });
}

test('who answers: the trader\'s own key first, then included coaching, then the old default', () => {
  assert.deepEqual(chain.primaryProviderModel({ deepseekApiKey: 'sk', coachRelay: true }), { provider: 'deepseek', model: chain.DEFAULT_DEEPSEEK_MODEL }, 'own key means unlimited, so it wins');
  assert.deepEqual(chain.primaryProviderModel({ coachRelay: true }), { provider: 'relay', model: chain.DEFAULT_DEEPSEEK_MODEL });
  assert.deepEqual(chain.primaryProviderModel({ deepseekApiKey: 'sk', disableDeepSeek: true, coachRelay: true }), { provider: 'relay', model: chain.DEFAULT_DEEPSEEK_MODEL });
  assert.deepEqual(chain.primaryProviderModel({}), { provider: 'gemini', model: chain.DEFAULT_GEMINI_MODEL }, 'no relay: unchanged');
  assert.deepEqual(chain.primaryProviderModel({ coachRelay: 'yes' }), { provider: 'gemini', model: chain.DEFAULT_GEMINI_MODEL }, 'only a real true turns it on');
});

test('a relay turn goes to the desk\'s own bridge with the bridge token, never to a model host, and the reply streams', () => withState({ port: 8765, token: 'bridge-token' }, '', '', async () => {
  const seenHttp = [], seenHttps = [];
  const r1 = stub(http, () => ({ status: 200, body: SSE_OK, headers: { 'content-type': 'text/event-stream' } }), seenHttp);
  const r2 = stub(https, () => ({ status: 500, body: '{}' }), seenHttps);
  try {
    const out = await run({ feature: 'jessi-tools', provider: 'relay', model: 'deepseek-flash', fallbackChain: chain.fallbackChainFor({ provider: 'relay', model: 'deepseek-flash' }) });
    assert.equal(out.text, 'You are flat.', JSON.stringify(out));
    assert.equal(seenHttps.length, 0, 'no model host was contacted from the desk');
    assert.equal(seenHttp.length, 1);
    const { options, body } = seenHttp[0];
    assert.deepEqual({ hostname: options.hostname, port: options.port, path: options.path, method: options.method }, { hostname: '127.0.0.1', port: 8765, path: '/ai', method: 'POST' });
    assert.equal(options.headers['X-Bridge-Token'], 'bridge-token');
    assert.equal(options.headers.Authorization, undefined, 'the desk holds no model key to send');
    const sent = JSON.parse(body);
    assert.equal(sent.feature, 'jessi-tools', 'the relay ledger records which agent');
    assert.equal(sent.messages[0].role, 'system');
    assert.equal(out.by.provider, 'relay');
    assert.deepEqual(out.issues, []);
  } finally { r1(); r2(); }
}));

test('an allowance refusal comes back at once with its code, and is not reported as a failed agent', () => withState({ port: 8765, token: 't' }, '', '', async () => {
  const seen = [];
  const restore = stub(http, () => ({ status: 429, body: '{"error":{"message":"coach unavailable: allowance_used","code":"allowance_used"},"left":0}', headers: { 'content-type': 'application/json' } }), seen);
  try {
    const t0 = Date.now();
    const out = await run({ feature: 'jessi-tools', provider: 'relay', model: 'deepseek-flash' });
    assert.ok(Date.now() - t0 < 3000, 'a 429 from the relay is not a per-minute rate limit to wait out');
    assert.equal(seen.length, 1, 'not retried');
    assert.match(out.errors[0], /coach unavailable: allowance_used/);
    assert.deepEqual(out.issues, [], 'the relay already told the founder; the desk does not report it again as a failure');
  } finally { restore(); }
}));

test('a relay refusal is never an agent issue, whatever the code', () => {
  for (const code of ['allowance_used', 'plan_ended', 'not_in_plan', 'service_limit', 'ledger_unreadable', 'provider_down', 'unsupported']) {
    assert.equal(agentIssues.fromError('jessi-tools', 'Included coaching/deepseek-flash: coach unavailable: ' + code), null, code);
  }
  assert.equal(agentIssues.fromError('jessi-tools', 'All providers failed').kind, 'failed', 'a real failure still is');
});

test('with no relay set up the provider is skipped, exactly like a provider with no key', () => withState(null, '', '', async () => {
  const out = await run({ feature: 'jessi-tools', provider: 'relay', model: 'deepseek-flash' });
  assert.match(out.errors[0], /not configured/);
  assert.equal(agent.keyFor('relay'), null);
}));

test('a bad relay setup is refused rather than half-used', () => {
  const saved = agent.relay;
  agent.initRelay({ port: 8765 }); assert.equal(agent.relay, null);
  agent.initRelay({ token: 'x' }); assert.equal(agent.relay, null);
  agent.initRelay({ port: 8765, token: 'x' }); assert.deepEqual(agent.relay, { port: 8765, token: 'x' });
  agent.initRelay(saved);
});
