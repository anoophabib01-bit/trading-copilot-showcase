// mcp-tool-policy.js — which tradingview-mcp tools may be called from OUTSIDE
// the server's own code (the `mcp-call` WebSocket route and every agent tool loop).
//
// TV_ALLOW_LIVE_ORDERS only decides whether trading_place_market_order and
// trading_cancel_order get registered. The ui_* tools below are registered
// unconditionally because server.js needs ui_evaluate for its own broker-panel
// reads, and any of them can press the same Buy/Sell/Cancel buttons directly:
// ui_evaluate runs arbitrary JS in the TradingView page, the rest click or type.
// So they sit behind the flag only by convention. This list closes that gap.
//
// The two trading_* names are here too: with the flag ON they exist, and a direct
// call would skip handleTradeConfirm, which must stay the only route to an order.
//
// server.js's own mcpBridge.callTool('ui_evaluate', ...) calls are unaffected:
// this is checked at the external entry points only, not inside the bridge.
'use strict';

const EXTERNALLY_REFUSED_TOOLS = new Set([
  'trading_place_market_order',
  'trading_cancel_order',
  'ui_evaluate',
  'ui_click',
  'ui_mouse_click',
  'ui_keyboard',
  'ui_type_text'
]);

function isExternallyRefused(name) {
  return EXTERNALLY_REFUSED_TOOLS.has(String(name));
}

module.exports = { EXTERNALLY_REFUSED_TOOLS, isExternallyRefused };
