'use strict';
// ── tier2-wiring.test.js (2026-09-23) ──────────────────────────────────────
// Tier 2 makes the chart SHOW what the detector and the protection do. A
// drawing that nothing removes, or an indicator-add that never fires, reads
// exactly like a working feature — so the wiring is pinned.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the EMA chart setup exists and fires from the D monitor start', () => {
  assert.ok(src.includes('async function ensureDChartIndicators('), 'ensureDChartIndicators is gone');
  const i = src.indexOf("if (dMonitor.unref) dMonitor.unref();");
  assert.ok(i > 0);
  const block = src.slice(i, i + 500);
  assert.ok(block.includes('ensureDChartIndicators()'), 'the monitor never puts the lines on the chart');
});

test('it adds the FULL indicator name with the right lengths — short names do not work', () => {
  const i = src.indexOf('async function ensureDChartIndicators(');
  const body = src.slice(i, i + 1300);
  assert.ok(body.includes("indicator: 'Moving Average Exponential'"), 'EMA short name is refused by the MCP');
  assert.ok(body.includes('length: 9') || body.includes("JSON.stringify({ length: length })"), 'length must be passed');
  assert.ok(body.includes('2 - emas.length'), 'existing studies must be counted, not duplicated');
});

test('the protection lines are drawn, remembered, and removed', () => {
  assert.ok(src.includes('async function drawProtectionLine('), 'drawProtectionLine is gone');
  const i = src.indexOf('async function drawProtectionLine(');
  const body = src.slice(i, i + 700);
  assert.ok(body.includes("shape: 'horizontal_line'"), 'must draw a horizontal line');
  assert.ok(body.includes('linecolor'), 'stop and target must be visually distinct');
  assert.ok(src.includes('stopLineId'), 'the line ids must be stored in the alert state');
  assert.ok(src.includes('targetLineId'), 'both lines');
  assert.ok(src.includes("draw_remove_one"), 'and removed when the position goes flat');
});

test('the pine-check server-side compile is reachable without the chart', () => {
  assert.ok(src.includes("case 'pine-check':"), 'no WS case for pine-check');
  const i = src.indexOf("case 'pine-check':");
  const block = src.slice(i, i + 300);
  assert.ok(block.includes("pine_check"), 'must call the MCP tool');
});

test('nothing in tier 2 reaches an order path', () => {
  const i = src.indexOf('async function ensureDChartIndicators(');
  const body = src.slice(i, src.indexOf('// ── PROTECTION ALERTS', i));
  // Comments are allowed to NAME the only order path — that is how the red
  // line is documented (the cycle-coach block between the two markers does
  // exactly that). The ban is on CALLING it, so scan code lines only.
  const codeOnly = body.split('\n').filter(function (line) { return !/^\s*\/\//.test(line); }).join('\n');
  for (const banned of ['placeMarketOrder', 'handleTradeConfirm', 'trading_cancel_order']) {
    assert.ok(!codeOnly.includes(banned), 'tier 2 must not reach ' + banned);
  }
});
