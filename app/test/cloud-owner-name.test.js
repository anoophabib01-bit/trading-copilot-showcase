// node --test test/cloud-owner-name.test.js
// 2026-11-18, Anoop: "remove my name from everywhere, it should say PayoutPartner." A customer on a cloud desk must
// never see or hear the owner's name: every agent prompt, tool description, tool result and app-attached user turn
// passes through the cloud rewrite (market-wording.js, installed on groq-agent.js by server.js only on a cloud or
// forex desk). The owner's own app installs no rewrite, so his personas stay word for word.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mw = require('../market-wording');
const tp = require('../trader-profile');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const SERVER = read('server.js');
const unescape = (s) => s.replace(/\\'/g, "'"); // a single-quoted source string's \' is ' at runtime
function literal(name) {
  const a = SERVER.indexOf('const ' + name + ' = `');
  assert.ok(a >= 0, name + ' not found');
  return SERVER.slice(a, SERVER.indexOf('`;\n', a));
}
function block(from, to) {
  const a = SERVER.indexOf(from); const b = SERVER.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from + ' block not found');
  return unescape(SERVER.slice(a, b));
}
const NAME = /Anoop|Habib/;

const doctrine = require('../prop-firm-doctrine');
const orch = fs.readFileSync(path.join(__dirname, '..', 'post-session-orchestrator.js'), 'utf8');
const ca = require('../claude-agent');

// Every system prompt and tool description a cloud desk's agents can be handed.
const PROMPTS = Object.fromEntries([
  ...['JESSI_PERSONA', 'JESSI_PERSONA_VOICE', 'SCALPER_PERSONA', 'LOOP_AGENT_PERSONA', 'POST_SESSION_ANALYST_PERSONA',
    'ANALYSIS_DEBATE_PERSONA', 'JUDGE_PERSONA', 'REFUTER_PERSONA', 'ICT_PO3_PERSONA'].map((n) => [n, literal(n)]),
  ['JESSI_TOOLS', block('const JESSI_TV_TOOLS = [', 'const JESSI_TOOLS = [')],
  ['SCALPER_TOOLS', block('const SCALPER_TOOLS = [', '];')],
  ['LEAN_PERSONA', require('../lean-brain').LEAN_PERSONA],
  ['PO3_CLOUD_PERSONA', require('../cloud-chart-brief').PO3_PERSONA],
  ['DEVA_DOCTRINE', doctrine.DEVA_DOCTRINE],
  ['LOOP_PERSONA_SECTION', doctrine.LOOP_PERSONA_SECTION],
  ['DEVA_JESSI_SECTION', doctrine.DEVA_JESSI_SECTION],
  ['DEVA_SCALPER_SECTION', doctrine.DEVA_SCALPER_SECTION],
  ['ORCHESTRATOR_WORKERS', unescape(orch.slice(orch.indexOf('const TOPICS = {')))],
]);
// The legacy main chat ('chat-send', claude-agent.js) and Telegram: the cloud workspace never sends 'chat-send', and
// this prompt is the owner's whole rulebook (firm, account history). Checked for the name only.
const NAME_ONLY = {
  MAIN_CHAT_EVAL: ca._debug.buildSystemPrompt('eval', {}),
  MAIN_CHAT_FUNDED: ca._debug.buildSystemPrompt('funded', {}),
  MAIN_CHAT_TOOLS: ca._debug.ALL_TOOLS.map((t) => t.description).join('\n'),
};

// What the app hands an agent as a USER turn: the Scalper's seed header and the Loop's doctrine block.
const USER_TURNS = {
  scalperSeed: 'CONTEXT (auto-attached, not typed by Anoop):\n## TRADES TODAY\n3 trades, -$120.00 net',
  loopContext: block("parts.push('\\n## PROP-FIRM DOCTRINE", "parts.push(propFirmDoctrine.LOOP_DOCTRINE);") + '\n' + doctrine.LOOP_DOCTRINE,
  marketState: 'MNQ1! 15m — 1H bias: bullish (Daily is Anoop\'s read — not provided)',
};

for (const [desk, rewrite] of [['futures cloud desk', mw.freshRewrite(() => null)], ['forex desk', mw.forexRewrite(() => null)]]) {
  test(desk + ': no prompt or tool description names the owner or puts his history on the trader', () => {
    for (const [name, text] of Object.entries(PROMPTS)) {
      const out = rewrite.prompt(text);
      assert.doesNotMatch(out, NAME, name + ' still names the owner');
      assert.deepEqual(mw.ownerLeaks(out), [], name + ' still says: ' + mw.ownerLeaks(out).join(', '));
    }
    for (const [name, text] of Object.entries(NAME_ONLY)) assert.doesNotMatch(rewrite.prompt(text), NAME, name + ' still names the owner');
  });

  test(desk + ': the turns the app attaches as user messages carry no owner name', () => {
    for (const [name, text] of Object.entries(USER_TURNS)) {
      const out = rewrite.message(text);
      assert.doesNotMatch(out, NAME, name + ' still names the owner');
      assert.deepEqual(mw.ownerLeaks(out), [], name + ' still says: ' + mw.ownerLeaks(out).join(', '));
    }
    assert.match(rewrite.message(USER_TURNS.scalperSeed), /not typed by the trader/);
    assert.match(rewrite.message(USER_TURNS.scalperSeed), /-\$120\.00 net/); // numbers untouched
  });
}

test('a cloud trader who set a name is addressed by it', () => {
  const priya = tp.resolve({ traderName: 'Priya' });
  const out = mw.freshRewrite(() => priya).prompt(PROMPTS.JESSI_PERSONA);
  assert.match(out, /Priya's accountability coach/);
  assert.doesNotMatch(out, NAME);
});

test('the user-turn rewrite changes nothing but the owner strings', () => {
  const said = 'I traded MNQ on Lucid with 4 contracts and lost $300 on NinjaTrader.';
  assert.equal(mw.ownerOnly(said), said);
  assert.equal(mw.forexRewrite(() => null).message(said), said); // a forex desk's user words are not forex-rewritten
});

test('groq-agent: the message hook reaches user and tool turns, text parts only, without mutating the caller', () => {
  const { rewriteContent } = require('../groq-agent')._debug;
  const fn = (s) => mw.ownerOnly(s);
  assert.equal(rewriteContent("Anoop's day", fn), "the trader's day");
  const img = { type: 'image_url', image_url: { url: 'data:x' } };
  const parts = [{ type: 'text', text: 'not typed by Anoop' }, img];
  const out = rewriteContent(parts, fn);
  assert.equal(out[0].text, 'not typed by the trader');
  assert.equal(out[1], img);
  assert.equal(parts[0].text, 'not typed by Anoop');
  const src = read('groq-agent.js');
  assert.match(src, /messages = rewriteMessages\(messages, rewrite\);/); // JI1: the map moved into rewriteMessages (test/lean-cache-layout.test.js)
  assert.match(src, /if \(\(m\.role === 'user' \|\| m\.role === 'tool'\) && rewrite\.message\) return \{ \.\.\.m, content: rewriteContent\(m\.content, rewrite\.message\) \};/);
});

test('owner app unchanged: no rewrite is installed outside a cloud or forex desk, and his personas keep his name', () => {
  assert.match(read('groq-agent.js'), /this\.promptRewrite = null;/);
  const sets = SERVER.split('\n').filter((l) => /groqAgent\.promptRewrite = /.test(l));
  assert.equal(sets.length, 2, 'the rewrite is set in exactly two places');
  assert.match(sets[0], /^if \(marketProfile\.profile\(\)\.market === 'forex'\) /);
  assert.match(sets[1], /^else if \(CLOUD_DESK\) /);
  assert.match(SERVER, /const CLOUD_DESK = NT8_MODE && process\.env\.MNQ_CLOUD_DESK === '1';/);
  // The source personas are the owner's wording and are not edited by this change.
  assert.match(PROMPTS.JESSI_PERSONA, /Anoop Habib's accountability coach/);
  assert.match(PROMPTS.SCALPER_PERSONA, /Anoop Habib's specialist scalping coach/);
  assert.match(PROMPTS.LOOP_AGENT_PERSONA, /Anoop's own words, 2026-09-03/);
  assert.match(SERVER, /'CONTEXT \(auto-attached, not typed by Anoop\):\\n'/);
});
