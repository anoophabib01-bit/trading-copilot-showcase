'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { EXTERNALLY_REFUSED_TOOLS, isExternallyRefused } = require('../mcp-tool-policy');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('every tool that can press a broker button is refused externally', () => {
  for (const name of ['ui_evaluate', 'ui_click', 'ui_mouse_click', 'ui_keyboard', 'ui_type_text',
    'trading_place_market_order', 'trading_cancel_order']) {
    assert.equal(isExternallyRefused(name), true, name);
  }
});

test('the read and chart tools the renderer really uses stay allowed', () => {
  for (const name of ['quote_get', 'chart_get_state', 'chart_set_timeframe', 'data_get_ohlcv',
    'capture_screenshot', 'trading_get_positions', 'trading_probe_order_entry']) {
    assert.equal(isExternallyRefused(name), false, name);
  }
});

test('non-string names cannot slip past the check', () => {
  assert.equal(isExternallyRefused(['ui_evaluate']), true);
  assert.equal(isExternallyRefused(undefined), false);
});

test('new ui.js tools must be classified: nothing click-capable is added silently', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'tradingview-mcp', 'src', 'tools', 'ui.js'), 'utf8');
  const registered = [...src.matchAll(/server\.tool\('([a-z_]+)'/g)].map((m) => m[1]);
  const known = new Set(['ui_open_panel', 'ui_fullscreen', 'ui_hover', 'ui_scroll', 'ui_find_element',
    'layout_list', 'layout_switch']);
  for (const name of registered) {
    assert.ok(EXTERNALLY_REFUSED_TOOLS.has(name) || known.has(name),
      name + ' is unclassified: decide whether it can press a broker button');
  }
});

test('the mcp-call route refuses before it reaches the bridge', () => {
  const src = read('server.js');
  const start = src.indexOf('async function handleMCPCall(');
  const body = src.slice(start, start + 900);
  assert.ok(start > 0);
  assert.ok(body.indexOf('isExternallyRefused(name)') > 0);
  assert.ok(body.indexOf('isExternallyRefused(name)') < body.indexOf('mcpBridge.callTool'));
});

test('agent tool loops inherit the same list through BLOCKED_TOOLS', () => {
  const src = read('groq-agent.js');
  assert.match(src, /\.\.\.EXTERNALLY_REFUSED_TOOLS/);
  // 2026-11-10 security audit moved the check into toolRefusal(), which also refuses any tool not offered that turn;
  // the tool loop calls it for every tool call (X10, 2026-11-18: this pin still looked for the old inline check).
  assert.match(src, /function toolRefusal\(tools, name\) \{\s*if \(BLOCKED_TOOLS\.has\(name\)\)/);
  assert.match(src, /const refusal = toolRefusal\(tools, tc\.name\);/);
});

test('no renderer code calls a refused tool, so owner behaviour does not change', () => {
  for (const rel of ['renderer/app.js', 'renderer/ws-client.js', 'renderer/design/ui_kits/payoutpartner/live-ws.js']) {
    const src = read(rel);
    for (const name of EXTERNALLY_REFUSED_TOOLS) {
      assert.equal(src.indexOf("'" + name + "'"), -1, rel + ' calls ' + name);
    }
  }
});
