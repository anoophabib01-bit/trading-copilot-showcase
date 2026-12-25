'use strict';
// X31/X35 (2026-11-19), found by auditing Anoop's own live desks:
//   - panel repair re-renders a TradingView broker tab. On NinjaTrader the tool is a documented no-op, so the
//     repair could never adopt rows, yet it still ran and took the broker lock on every poll (45 times in two
//     hours on the live futures desk).
//   - the boot-time order-path probe is the same kind of TradingView panel read, and a cloud desk cannot place
//     an order at all, so it only ever logged "order entry: unknown (ticket undefined, place undefined)".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const ADAPTER = fs.readFileSync(path.join(__dirname, '..', 'nt8-tool-adapter.js'), 'utf8').replace(/\r\n/g, '\n');

test('the NinjaTrader adapter really does answer the panel-refresh tools as skipped', () => {
  // This is WHY the gate exists: if the adapter ever starts really refreshing, revisit it.
  assert.match(ADAPTER, /DRAWING_TOOLS = new Set\(\[[^\]]*'trading_refresh_panel_table'/);
  assert.match(ADAPTER, /DRAWING_TOOLS = new Set\(\[[^\]]*'trading_refresh_orders_table'/);
  assert.match(ADAPTER, /DRAWING_TOOLS\.has\(name\)\) return envelope\(\{ success: true, skipped:/);
});

test('panel repair is off wherever the platform has no broker panel', () => {
  assert.match(SRC, /const CAN_REPAIR_BROKER_PANEL = !NT8_MODE;/);
});

test('every repair trigger is behind that gate — no un-gated refresh call is left', () => {
  const triggers = SRC.match(/if \([^)]*panelRepair\.ACTION\.REPAIR\) \{/g) || [];
  assert.ok(triggers.length >= 3, 'expected the three repair sites, found ' + triggers.length);
  triggers.forEach((t) => assert.ok(t.includes('CAN_REPAIR_BROKER_PANEL'), 'un-gated repair trigger: ' + t));
  // The G28 positions re-render is the third site and is written differently.
  assert.match(SRC, /if \(CAN_REPAIR_BROKER_PANEL && \(posQuality\.state === 'unreadable' \|\| posQuality\.state === 'suspect'\)\)/);
});

