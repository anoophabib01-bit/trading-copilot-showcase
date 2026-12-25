'use strict';
// JI1 (2026-11-20): the lean chat keeps the system prompt byte-identical from turn to turn and sends the
// live numbers as the LAST message, so DeepSeek's prefix cache covers the persona, the reply contract and
// the whole earlier conversation. Measured on two consecutive turns: 30% of the prompt from cache with the
// card inside the system prompt, 85% with it last.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const lb = require('../lean-brain');
const { rewriteMessages } = require('../groq-agent')._debug;

test('the stable system prompt carries the persona and the contract, and nothing that changes', () => {
  const s = lb.leanStableSystem('\n\nCONTRACT');
  assert.ok(s.startsWith(lb.LEAN_PERSONA));
  assert.ok(s.endsWith('CONTRACT'));
  assert.equal(lb.leanStableSystem('\n\nCONTRACT'), s, 'same input, same bytes');
  assert.equal(lb.leanStableSystem(), lb.LEAN_PERSONA);
});

test('the live block goes last, as a system message, without touching the conversation', () => {
  const convo = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'done?' }];
  const copy = JSON.parse(JSON.stringify(convo));
  const out = lb.withLiveBlock(convo, 'SITUATION CARD\nflat');
  assert.deepEqual(convo, copy, 'input not mutated');
  assert.deepEqual(out.slice(0, 3), convo, 'the earlier turns are unchanged, so they stay a cache prefix');
  assert.deepEqual(out[3], { role: 'system', content: lb.LIVE_NOTE + '\nSITUATION CARD\nflat' });
  // Sent on its own, the card was named in replies 6 times in 20 (2 in 20 inside the system prompt). The note is the fix.
  assert.match(lb.LIVE_NOTE, /Never write the word "card"/);
  assert.equal(out.length, 4);
});

test('no live block, no extra message', () => {
  const convo = [{ role: 'user', content: 'hi' }];
  assert.deepEqual(lb.withLiveBlock(convo, ''), convo);
  assert.deepEqual(lb.withLiveBlock(null, 'x'), [{ role: 'system', content: lb.LIVE_NOTE + '\nx' }]);
});

test('a system message inside the conversation gets the same wording rewrite as the system prompt', () => {
  // On a forex or customer desk the card used to be rewritten as part of the system prompt. It must not lose that.
  const rewrite = { prompt: (s) => s.replace(/contracts/g, 'lots'), message: (s) => s.replace(/Anoop/g, 'the trader') };
  const out = rewriteMessages([
    { role: 'user', content: 'Anoop here, 2 contracts' },
    { role: 'assistant', content: 'Anoop, 2 contracts' },
    { role: 'tool', content: 'Anoop' },
    { role: 'system', content: 'size cap 4 contracts' },
  ], rewrite);
  assert.equal(out[0].content, 'the trader here, 2 contracts', 'a user turn: owner words only');
  assert.equal(out[1].content, 'Anoop, 2 contracts', 'an assistant turn is left alone');
  assert.equal(out[2].content, 'the trader');
  assert.equal(out[3].content, 'size cap 4 lots', 'the live block: the full prompt rewrite');
});

test('no rewrite set, messages pass through', () => {
  const m = [{ role: 'system', content: 'x' }];
  assert.equal(rewriteMessages(m, null), m);
});

test('the lean Jessi chat uses the cache-friendly layout', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function handleJessiChat('), src.indexOf('async function handleJessiChat(') + 9000);
  assert.match(fn, /leanBrain\.leanStableSystem\(replyStyle\.OUTPUT_CONTRACT\)/);
  assert.match(fn, /leanBrain\.withLiveBlock\(messages, /);
  assert.doesNotMatch(fn, /leanSystemPrompt\(situationCardNow\(\)/, 'the card is no longer inside the system prompt');
});
