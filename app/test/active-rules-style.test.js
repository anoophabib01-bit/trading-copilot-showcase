'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const body = server.slice(server.indexOf('function getActiveRules('), server.indexOf('function saveRules('));

test('the active rules carry the chosen style', () => {
  assert.ok(body.includes('styleRules.overlayActiveStyle('));
  assert.ok(body.includes('styleRules.resolveStyles(raw'));
});

test('the active firm pack replaces the stale firm numbers', () => {
  assert.ok(body.includes('firmPacks.overlayPackOnRules('));
});

test('style rules change only through the Rulebook path', () => {
  const at = server.indexOf("case 'rules-set':");
  assert.ok(server.slice(at, at + 400).includes('delete msg.data.styleRules'));
  assert.ok(server.includes("case 'style-rule-set':"));
  assert.ok(server.includes("case 'rulebook-get':"));
});

test('each trade row records its style, stop and add-to-loser', () => {
  assert.ok(server.includes("row.style = rules.style || 'standard';"));
  assert.ok(server.includes('row.stopWorked = pw.stopWorked;'));
  assert.ok(server.includes("flags.push('no-stop')"));
  assert.ok(server.includes("flags.push('added-to-loser')"));
  assert.ok(server.includes('await observeProtection(rows);'));
});

test('a receipt fires at each close and plans are saved as if-then text', () => {
  assert.ok(server.includes('try { emitTradeReceipt(t); }'));
  assert.ok(server.includes("case 'trade-plan-commit':"));
  assert.ok(server.includes("case 'receipts-get':"));
});

test('the Loop does not run automatically at a close, and runs once at most', () => {
  const body = server.slice(server.indexOf('function maybeRunLoop('), server.indexOf('function maybeRunLoop(') + 3000);
  assert.ok(body.includes('getActiveRules().loopAutoOnClose !== true'));
  assert.ok(body.includes('if (spoke) return;'));
});

test('every Debate input starts with the live price, and the verdict is price-checked', () => {
  assert.ok(server.includes('priceLine + jessiDataContext'));
  assert.ok(server.includes('priceLine + analysisContext'));
  assert.ok(server.includes('priceLine + po3Context'));
  assert.ok(server.includes('const judgeContext = priceLine +'));
  assert.ok(server.includes('priceClaims.checkPriceClaims(fullText, debateQuote)'));
});

test('the Judge and the Loop use the shared short answer format', () => {
  assert.ok(server.includes('JUDGE_PERSONA + replyStyle.OUTPUT_CONTRACT'));
  assert.ok(server.includes('Five or six sentences in total, the decision included.'));
});

test('Debate can run as one call, switched off by default', () => {
  assert.ok(server.includes('getActiveRules().debate.singleCall === true'));
  const rules = require('../rules.json');
  assert.notEqual(rules.debate && rules.debate.singleCall, true);
});

test('the Loop, Judge and Scalper can each be given their own model', () => {
  assert.ok(server.includes('function modelForFeature('));
  assert.ok(server.includes("const judgePrimary = modelForFeature('judge');"));
  assert.ok(server.includes("const scalperPrimary = modelForFeature('scalper');"));
  assert.ok(server.includes("const primary = modelForFeature('loop');"));
});

test('a close with no saved row makes no card, never a stale one', () => {
  const body = server.slice(server.indexOf('function emitTradeReceipt('), server.indexOf('function receiptsKept('));
  assert.ok(!body.includes('rows.slice().sort((a, b) => b.x - a.x)[0]'));
  assert.ok(body.includes("no saved row for this close yet, so no card"));
});

test('Session Thread: only no-stop and oversize pop up, technical notes go behind the scenes', () => {
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  const routes = ws.slice(ws.indexOf('var ROUTES = {'), ws.indexOf('function routeOf('));
  const popups = [...routes.matchAll(/'([a-z*-]+)': 'popup'/g)].map((m) => m[1]).sort();
  assert.deepEqual(popups, ['oversize', 'protect-no-stop']);
  for (const k of ["'gu-*': 'backstage'", "'trade-closed': 'backstage'", "'pnl-x': 'backstage'"]) assert.ok(routes.includes(k), k);
  assert.ok(server.includes("case 'session-decision':"));
});

test('with no AI key the chat answers from code instead of failing', () => {
  assert.ok(server.includes("if (!aiAvailable()) { replyWithoutAi(ws, msg, 'jessi-chat-done'); break; }"));
  // X4 (2026-11-18): a cloud desk also takes the no-AI rules check for Debate (Paddle: no verdict on a customer desk).
  assert.ok(server.includes("if (CLOUD_DESK || !aiAvailable()) { replyWithoutAi(ws, msg, 'debate-judge-done'); break; }"));
  assert.ok(server.includes("if (!aiAvailable()) { replyWithoutAi(ws, msg, 'scalper-done'); break; }"));
  assert.ok(server.includes("case 'ai-status-get':"));
});
