// node --test test/market-wording.test.js
// Forex desk F3 (design specs/2026-11-16-forex-desk-design.md §5 "Jessi's wording", anti-goal "a forex screen shows a
// futures fact"): every agent prompt on a forex desk is rewritten into forex terms at the one transport all agents
// share (groq-agent.js). A futures desk never runs the rewrite, so its prompts stay byte-identical.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mw = require('../market-wording');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const SERVER = read('server.js').replace(/\r\n/g, '\n'); // template literals see LF
// A persona's template literal, as written in server.js (interpolations stay as text; they are other strings).
function literal(src, name) {
  const a = src.indexOf('const ' + name + ' = `');
  assert.ok(a >= 0, name + ' not found');
  return src.slice(a, src.indexOf('`;\n', a));
}
function block(src, from, to) {
  const a = src.indexOf(from); const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from + ' block not found');
  return src.slice(a, b);
}
const PERSONAS = ['JESSI_PERSONA', 'JESSI_PERSONA_VOICE', 'ANALYSIS_DEBATE_PERSONA', 'JUDGE_PERSONA', 'ICT_PO3_PERSONA',
  'POST_SESSION_ANALYST_PERSONA', 'SCALPER_PERSONA'];
const SOURCES = Object.fromEntries([
  ...PERSONAS.map((n) => [n, literal(SERVER, n)]),
  ['JESSI_TOOLS', block(SERVER, 'const JESSI_TV_TOOLS = [', 'const JESSI_TOOLS = [')],
  ['SCALPER_TOOLS', block(SERVER, 'const SCALPER_TOOLS = [', '];')],
  ['DEVA_JESSI_SECTION', require('../prop-firm-doctrine').DEVA_JESSI_SECTION],
  ['LEAN_PERSONA', require('../lean-brain').LEAN_PERSONA],
  ['PO3_CLOUD_PERSONA', require('../cloud-chart-brief').PO3_PERSONA], // X23
  ['OUTPUT_CONTRACT', require('../reply-style').OUTPUT_CONTRACT],
]);

test('every agent prompt, rewritten for forex, carries no futures fact and no owner detail', () => {
  for (const [name, text] of Object.entries(SOURCES)) {
    const out = mw.forexPrompt(text);
    assert.deepEqual(mw.futuresLeaks(out), [], name + ' still says: ' + mw.futuresLeaks(out).join(', '));
  }
});

test('every sentence in the forex table still exists in a prompt (a persona edit cannot silently skip it)', () => {
  const all = Object.values(SOURCES).join('\n');
  for (const [from] of mw.FOREX_SENTENCES) assert.ok(all.includes(from), 'no prompt contains: ' + from.slice(0, 80));
});

test('the leak check catches what it must', () => {
  assert.deepEqual(mw.futuresLeaks('size 2 contracts on MNQ in NinjaTrader, Lucid account'), ['contracts', 'MNQ', 'NinjaTrader', 'Lucid']);
  assert.deepEqual(mw.futuresLeaks('0.50 lots on XAUUSD in MetaTrader 5, 12 points on US100'), []);
});

test('money, prices and counts pass through untouched', () => {
  const ctx = 'TODAY: 11 trades, -$1,476.62 net, balance $98,292.73. Open: XAUUSD 0.02 lots @ 4,012.35, stop 3,998.10. 3 losses.';
  assert.equal(mw.forexPrompt(ctx), ctx);
});

test('the fallback words: lots, pips, MetaTrader 5, the forex twins of MNQ and MGC', () => {
  assert.equal(mw.forexPrompt('took 4 contracts'), 'took 4 lots');
  assert.equal(mw.forexPrompt('one contract'), 'one lot');
  assert.equal(mw.forexPrompt('a 6-tick stop, 8 ticks'), 'a 6-pip stop, 8 pips');
  assert.equal(mw.forexPrompt('read it in NinjaTrader'), 'read it in MetaTrader 5');
  assert.equal(mw.forexPrompt('the live TradingView chart'), 'the live chart');
  assert.equal(mw.forexPrompt('MNQ and MGC'), 'US100 and XAUUSD');
  assert.equal(mw.forexPrompt('prop-firm futures trading'), 'prop-firm forex trading');
  assert.equal(mw.forexPrompt('the broker contract size'), 'the broker contract size'); // a broker spec, not a size word
});

test('the owner is not named on a forex desk; a configured trader is', () => {
  const tp = require('../trader-profile');
  const s = "You are Anoop Habib's coach. Anoop is in Hubballi, Karnataka, India.";
  assert.deepEqual(tp.leaks(mw.forexPrompt(s), tp.NEUTRAL), []);
  const priya = tp.resolve({ traderName: 'Priya' });
  assert.match(mw.forexPrompt(s, priya), /Priya's coach/);
});

test('tool descriptions are rewritten, names and schemas are not', () => {
  const tools = [{ type: 'function', function: { name: 'panel_order', description: 'size (whole contracts) on NinjaTrader',
    parameters: { type: 'object', properties: { size: { type: 'number', description: 'contracts' } }, required: ['size'] } } }];
  const out = mw.forexTools(tools);
  assert.equal(out[0].function.name, 'panel_order');
  assert.equal(out[0].function.description, 'size (lots, in 0.01 steps) on MetaTrader 5');
  assert.equal(out[0].function.parameters.properties.size.description, 'lots');
  assert.deepEqual(out[0].function.parameters.required, ['size']);
  assert.equal(tools[0].function.description, 'size (whole contracts) on NinjaTrader'); // the shared array is not mutated
});

test('a JSON tool result stays valid JSON after the rewrite', () => {
  const out = mw.forexPrompt(JSON.stringify({ rule: 'size cap 3 contracts/entry', symbol: 'MNQ', note: "Anoop's day, 4-tick stop" }));
  assert.deepEqual(JSON.parse(out), { rule: 'size cap 3 lots/entry', symbol: 'US100', note: "the trader's day, 4-pip stop" });
});

test('groq-agent: no rewrite unless one is set (futures); the forex hook reaches system prompt, tools and tool results', () => {
  const src = read('groq-agent.js');
  assert.match(src, /this\.promptRewrite = null;/);
  assert.match(src, /const rewrite = this\.promptRewrite;/);
  assert.match(src, /if \(rewrite\) \{ systemPrompt = rewrite\.prompt\(systemPrompt\); tools = rewrite\.tools\(tools\); \}/);
  assert.match(src, /content: rewrite && typeof resultText === 'string' \? rewrite\.prompt\(resultText\) : resultText \}/);
  assert.match(SERVER, /if \(marketProfile\.profile\(\)\.market === 'forex'\) groqAgent\.promptRewrite = marketWording\.forexRewrite\(\(\) => traderProfile\.resolve\(loadConfig\(\)\)\);/);
});

// ── Every user starts fresh (Anoop, 2026-11-17): no cloud desk's Jessi carries the owner's identity or history ──
test('fresh (any cloud desk): no owner name, city, firm or account history in any prompt', () => {
  for (const [name, text] of Object.entries(SOURCES)) {
    const out = mw.freshPrompt(text);
    assert.deepEqual(mw.ownerLeaks(out), [], name + ' (futures cloud) still says: ' + mw.ownerLeaks(out).join(', '));
    const fx = mw.forexPrompt(text);
    assert.deepEqual(mw.ownerLeaks(fx), [], name + ' (forex) still says: ' + mw.ownerLeaks(fx).join(', '));
  }
});

test('every owner sentence still exists in a prompt', () => {
  // Plus the prompt files themselves, single-quoted escapes undone (a tool description's \' is ' at runtime).
  const files = ['server.js', 'claude-agent.js', 'prop-firm-doctrine.js', 'post-session-orchestrator.js'].map((f) => read(f).replace(/\r\n/g, '\n').replace(/\\'/g, "'"));
  const all = Object.values(SOURCES).concat(files).join('\n');
  for (const [from] of mw.OWNER_SENTENCES) assert.ok(all.includes(from), 'no prompt contains: ' + from.slice(0, 80));
});

test('fresh keeps the futures facts of a futures desk and the coaching method', () => {
  const out = mw.freshPrompt(SOURCES.JESSI_PERSONA);
  assert.match(out, /MNQ/);
  assert.match(out, /LEAD WITH WHAT IS WORKING/);
  assert.match(out, /A RED DAY WITH CLEAN RULES IS A WIN/);
});

test('server: forex desk gets the forex rewrite, any other cloud desk the fresh one, the owner app none', () => {
  assert.match(SERVER, /else if \(CLOUD_DESK\) groqAgent\.promptRewrite = marketWording\.freshRewrite\(\(\) => traderProfile\.resolve\(loadConfig\(\)\)\);/);
});
