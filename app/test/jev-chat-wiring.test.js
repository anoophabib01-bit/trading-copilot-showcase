'use strict';
// ── jev-chat-wiring.test.js (2026-09-23) ───────────────────────────────────
// Anoop: "the output for every function should be displayed in chat."
//
// The battery broadcast had existed since the battery was written and NOTHING
// listened: server.js emitted {type:'jev-battery'} carrying a chat-safe line,
// ws-client.js had no case for it, and app.js had no renderer. Every run went
// into the socket and out of existence. A broadcast with no listener reads
// exactly like a working feature, which is why this is pinned.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const ws = fs.readFileSync(path.join(APP, 'renderer', 'ws-client.js'), 'utf8');
const ui = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

test('the server still broadcasts jev-battery', () => {
  assert.ok(srv.includes("type: 'jev-battery'"), 'the battery broadcast is gone');
});

test('ws-client has a case for jev-battery — a broadcast with no listener is dead', () => {
  assert.ok(ws.includes("case 'jev-battery':"), 'no case: every battery run dies in the socket');
});

test('ws-client exposes the subscription and emits it', () => {
  assert.ok(ws.includes("emit('jev:battery', msg)"), 'must emit for subscribers');
  assert.ok(ws.includes('onJevBattery:'), 'must expose onJevBattery');
});

test('app.js renders it into chat, not into a panel only', () => {
  assert.ok(ui.includes('function renderJevBattery('), 'renderJevBattery is missing');
  const i = ui.indexOf('function renderJevBattery(');
  const block = ui.slice(i, i + 1400);
  assert.ok(block.includes('addSystemMessage('), 'it must reach the chat pane');
});

test('the battery renderer shows band WORDS, never a raw confidence', () => {
  const i = ui.indexOf('function renderJevBattery(');
  const block = ui.slice(i, i + 1400);
  // The payload carries a pre-built chat-safe line; the renderer must not
  // invent its own numeric formatting of an answer.
  assert.ok(!/confidence/i.test(block), 'the renderer must not touch a confidence field');
  assert.ok(!/toFixed\(2\)/.test(block), 'and must not format a number out of one');
});

test('the router read reaches chat as well as the panel', () => {
  assert.ok(ui.includes('JEV ROUTER'), 'the router read is still panel-only');
});

test('the in-trade and ticket outputs are still wired (regression guard)', () => {
  assert.ok(ws.includes("case 'in-trade':"), 'in-trade handler lost');
  assert.ok(ws.includes("case 'shadow-ticket':"), 'shadow-ticket handler lost');
  assert.ok(ui.includes('function renderShadowTicket('), 'renderShadowTicket lost');
});
