'use strict';
// Cloud desk, 2026-11-17: Jessi answered "4H bias" with "the chart isn't connected, reconnect MT5" while MT5 was
// connected. No bars reach a cloud desk; the add-on's bias result does, and only the watchers read it. This pins the
// agents' chart block and its wiring for Jessi (chat, voice, debate) and the Scalper.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { brief, HEAD } = require('../cloud-chart-brief');

const READ = {
  symbol: 'XAUUSD', price: 3863.9, locked: false,
  reads: { 240: 'bullish', 60: 'bearish', 15: 'bearish' },
  gate: { ok: true, bias: 'bearish', confirmation: 'confirmed' },
  near: [{ label: 'Asia high', price: 3879.87, status: 'untested' }, { label: 'London low', price: 3852.74, status: 'tested' }],
};

test('with a bias result: every timeframe, the gate, price, levels and PO3, and the rule to reason only from them', () => {
  const t = brief(READ, { phase: 'MANIPULATION', reason: 'swept Asia low' }, 'MetaTrader 5');
  assert.ok(t.startsWith(HEAD));
  assert.match(t, /4H bullish · 1H bearish · 15M bearish/);
  assert.match(t, /Gate \(15M\): bearish, 1H confirms\./);
  assert.match(t, /XAUUSD 3,?863\.9/);
  assert.match(t, /Above: Asia high 3,?879\.87/);
  assert.match(t, /Below: London low 3,?852\.74/);
  assert.match(t, /Power of 3: MANIPULATION \(swept Asia low\)\./);
  assert.match(t, /no tool to read bars/);
  assert.match(t, /Never invent a level, a bar or a timeframe/);
  assert.doesNotMatch(t, /Setup call/, 'the no-AI "needs AI" line is not for the AI');
});

test('no bias result yet: say so, never "reconnect", never guess from levels', () => {
  const t = brief({ symbol: 'XAUUSD', locked: false }, null, 'MetaTrader 5');
  assert.match(t, /No 4H, 1H or 15M read has arrived from the MetaTrader 5 add-on yet/);
  assert.match(t, /do not tell the trader to reconnect/);
  assert.match(t, /Never infer a bias from levels or price alone/);
});

test('plan without chart checks: the plan says why, not a fault', () => {
  const t = brief({ symbol: 'XAUUSD', locked: true }, null, 'MetaTrader 5');
  assert.match(t, /not on this trader's plan/);
  assert.doesNotMatch(t, /reconnect/);
});

test('an UNCLEAR PO3 read adds no line', () => {
  assert.doesNotMatch(brief(READ, { phase: 'UNCLEAR', reason: 'outside session' }, 'MetaTrader 5'), /Power of 3/);
});

test('server.js hands the block to every agent on a cloud desk and drops the bar tools there', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(s, /if \(CLOUD_DESK\) \{\n    parts\.push\('\\n' \+ cloudChartContext\(\)\);\n  \} else if \(!chartReadable\(\) && NT8_MODE\)/, 'Jessi full context and the debate (buildJessiContext)');
  assert.match(s, /CLOUD_DESK \? JESSI_CLOUD_TOOLS : JESSI_TOOLS/, 'Jessi chat: no chart tools on a cloud desk');
  assert.match(s, /CLOUD_DESK \? JESSI_CLOUD_TOOLS : JESSI_VOICE_TOOLS/, 'Jessi voice: no chart tools on a cloud desk');
  assert.match(s, /\+ \(CLOUD_DESK \? '\\n\\n' \+ cloudChartContext\(\) : ''\)/, 'Jessi voice gets the read');
  assert.match(s, /if \(CLOUD_DESK\) seed\.push\('\\n' \+ cloudChartContext\(\)\);/, 'the Scalper gets the read');
  assert.match(s, /async function maybeFetchTVSnapshot\(text\) \{\n  if \(CLOUD_DESK\) return null;/, 'no "check the connection" note on a cloud desk');
  assert.match(s, /\$\{NT8_MODE && !CLOUD_DESK \? `\n\n## READING OTHER TIMEFRAMES/, 'the "use data_get_ohlcv 240" section stays off a cloud desk');
});

test('no-AI answer on a cloud desk with no read: "the add-on has not sent one", not "check the platform is connected"', () => {
  const noAi = require('../no-ai-chart');
  const four = noAi.render({ ask: { kind: 'structure', tf: '240' }, frames: {}, cloud: true, locked: false, symbol: 'XAUUSD' });
  const full = noAi.render({ ask: { kind: 'analysis' }, frames: {}, cloud: true, locked: false, symbol: 'XAUUSD' });
  for (const t of [four, full]) { assert.match(t, /add-on yet, so there is no bias to show/); assert.doesNotMatch(t, /connected/); }
  assert.match(noAi.render({ ask: { kind: 'structure', tf: '240' }, frames: {} }), /Check that .* is connected/, 'the local app keeps its own wording');
  assert.match(noAi.render({ ask: { kind: 'structure', tf: '240' }, frames: {}, cloud: true, locked: true }), /Elite plan/);
});
