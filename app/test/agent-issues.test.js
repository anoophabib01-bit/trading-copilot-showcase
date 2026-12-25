'use strict';
// Agent issues -> founder alert, the desk half (Anoop, 2026-11-20: "make sure the admin knows when any of the
// agents including Jessi has any kind of issue"). Every agent's call goes through groq-agent.stream, so the
// transport is the one place that sees a failure, a fallback to the backup model, an empty reply or a timeout.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ai = require('../agent-issues');

test('every agent\'s call site maps to the agent the founder knows by name', () => {
  assert.equal(ai.agentFor('jessi-tools'), 'jessi');
  assert.equal(ai.agentFor('chat'), 'jessi');
  assert.equal(ai.agentFor('day-coach-prose'), 'jessi');
  assert.equal(ai.agentFor('trade-coach-prose'), 'jessi');
  assert.equal(ai.agentFor('voice'), 'voice');
  assert.equal(ai.agentFor('scalper'), 'scalper');
  assert.equal(ai.agentFor('loop'), 'loop');
  assert.equal(ai.agentFor('post-session'), 'analyst');
  assert.equal(ai.agentFor('debate-agent'), 'debate');
  assert.equal(ai.agentFor('judge'), 'judge');
  assert.equal(ai.agentFor('ict-po3'), 'po3');
  assert.equal(ai.agentFor(null), 'jessi', 'an untagged call is still reported, never dropped');
  assert.equal(ai.agentFor('something-new'), 'jessi');
});

test('every feature tag used in server.js is one this file maps on purpose', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const tags = [...new Set([...src.matchAll(/feature: '([a-z0-9-]+)'/g)].map((m) => m[1]))];
  assert.ok(tags.length >= 9, 'found the call sites');
  for (const t of tags) assert.ok(Object.prototype.hasOwnProperty.call(ai.FEATURE_AGENT, t), 'unmapped feature tag: ' + t);
});

test('a fallback to the backup model is reported, and an empty reply is its own kind', () => {
  assert.deepEqual(ai.fromFallback('judge', 'DeepSeek/deepseek-flash', 'Gemini/gemini-3.5-flash', 'HTTP 503'),
    { agent: 'judge', kind: 'fallback', detail: 'DeepSeek/deepseek-flash -> Gemini/gemini-3.5-flash: HTTP 503', context: { feature: 'judge', from: 'DeepSeek/deepseek-flash', to: 'Gemini/gemini-3.5-flash' } });
  assert.equal(ai.fromFallback('loop', 'a', 'b', 'empty reply (finish_reason: length)').kind, 'empty_reply');
});

test('a failed turn is reported; a timeout is its own kind; a cancel or a missing key is not an agent issue', () => {
  assert.deepEqual(ai.fromError('post-session', 'All providers failed: DeepSeek 502, Gemini 429'),
    { agent: 'analyst', kind: 'failed', detail: 'All providers failed: DeepSeek 502, Gemini 429', context: { feature: 'post-session' } });
  assert.equal(ai.fromError('voice', 'Request timed out after 90s').kind, 'timeout');
  assert.equal(ai.fromError('jessi-tools', 'Cancelled.'), null);
  assert.equal(ai.fromError('jessi-tools', 'DeepSeek API key not configured. Add a free key from platform.deepseek.com in Settings.'), null);
});

test('the detail is cut short, so a long provider error cannot carry a prompt with it', () => {
  assert.equal(ai.fromError('chat', 'x'.repeat(2000)).detail.length, 300);
});

test('the reporter sends each agent-and-kind once in ten minutes, and never throws', async () => {
  let t = 1000; const sent = [];
  const report = ai.reporter({ send: async (i) => { sent.push(i.agent + ':' + i.kind); }, now: () => t });
  report({ agent: 'jessi', kind: 'failed', detail: 'a', context: {} });
  report({ agent: 'jessi', kind: 'failed', detail: 'b', context: {} });
  report({ agent: 'jessi', kind: 'fallback', detail: 'c', context: {} });
  report({ agent: 'loop', kind: 'failed', detail: 'd', context: {} });
  report(null);
  assert.deepEqual(sent, ['jessi:failed', 'jessi:fallback', 'loop:failed']);
  t += 10 * 60 * 1000 + 1;
  report({ agent: 'jessi', kind: 'failed', detail: 'e', context: {} });
  assert.equal(sent.length, 4);
  const broken = ai.reporter({ send: () => { throw new Error('bridge down'); }, now: () => t });
  assert.doesNotThrow(() => broken({ agent: 'jessi', kind: 'failed', detail: 'x', context: {} }));
  const rejecting = ai.reporter({ send: () => Promise.reject(new Error('bridge down')), now: () => t });
  assert.doesNotThrow(() => rejecting({ agent: 'jessi', kind: 'failed', detail: 'x', context: {} }));
  await new Promise((r) => setImmediate(r)); // an unhandled rejection here would fail the run
});

test('the desk and the cloud agree on the agent and kind names', () => {
  const cloud = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'functions', '_shared', 'agent-issues.js'), 'utf8');
  const set = (name) => [...cloud.match(new RegExp('export const ' + name + ' = new Set\\(\\[([^\\]]*)\\]'))[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]);
  const agents = set('AGENTS'), kinds = set('KINDS');
  for (const a of new Set(Object.values(ai.FEATURE_AGENT))) assert.ok(agents.includes(a), 'the cloud does not know agent ' + a);
  for (const k of ai.DESK_KINDS) assert.ok(kinds.includes(k), 'the cloud does not know kind ' + k);
});

test('the transport reports through one chokepoint, and only a cloud desk installs the sink', () => {
  const agent = fs.readFileSync(path.join(__dirname, '..', 'groq-agent.js'), 'utf8');
  assert.match(agent, /this\.issueSink = null;/);
  assert.match(agent, /agentIssues\.fromFallback\(opts\.feature/);
  assert.match(agent, /agentIssues\.fromError\(opts\.feature/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /if \(CLOUD_DESK\) groqAgent\.issueSink = agentIssues\.reporter\(/);
  assert.match(server, /mcpBridge\.reportAgentIssue/);
});
