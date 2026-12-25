// 2026-11-10 security audit lead: the main chat agent executed ANY tool name the
// model emitted unless it was on a short denylist. Injected chart/book/chat text
// could steer it into tools it was never offered (pine_set_source, pine_save,
// tab_close, layout_switch...). A model may now only call tools offered that turn.
const test = require('node:test');
const assert = require('node:assert');
const { toolRefusal } = require('../groq-agent')._debug;

const offered = [
  { type: 'function', function: { name: 'chart_get_state', parameters: {} } },
  { type: 'function', function: { name: 'recall_chat', parameters: {} } },
];

test('an offered tool is allowed', () => {
  assert.strictEqual(toolRefusal(offered, 'chart_get_state'), null);
  assert.strictEqual(toolRefusal(offered, 'recall_chat'), null);
});

test('a tool the model was NOT offered is refused, even if not denylisted', () => {
  for (const name of ['pine_set_source', 'pine_save', 'tab_close', 'layout_switch', 'ui_open_panel']) {
    assert.match(toolRefusal(offered, name), /not offered/, name);
  }
});

test('denylisted tools stay refused even if a caller offers them', () => {
  const bad = offered.concat([{ type: 'function', function: { name: 'trading_place_market_order' } }]);
  assert.match(toolRefusal(bad, 'trading_place_market_order'), /hard-blocked/);
});

test('bare {name} tool definitions are understood too', () => {
  assert.strictEqual(toolRefusal([{ name: 'diagnose_day' }], 'diagnose_day'), null);
});

test('with no tools offered, every tool call is refused', () => {
  assert.ok(toolRefusal([], 'chart_get_state'));
  assert.ok(toolRefusal(undefined, 'chart_get_state'));
});

test('the main chat executor can launch TradingView but never kill it', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(name === 'tv_launch'\) args = Object\.assign\(\{\}, args, \{ kill_existing: false \}\);/);
});
