'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fx = require('../fixes');

const ctx = { account: 'LFE0256TEST0001', firm: 'Lucid Trading', connection: 'NoConnection', connected: ['Sim101', 'TDFY0001'] };

test('an unconnected account gets steps that name its account and firm, and what is connected now', () => {
  const f = fx.fixFor('nt8-account-noconnection', ctx);
  assert.match(f.title, /isn't connected in NinjaTrader/);
  assert.match(f.steps.join(' '), /Connections/);
  assert.match(f.steps.join(' '), /Lucid Trading/);
  assert.match(f.title + f.steps.join(' '), /LFE0…0001/, 'the account is shown masked');
  assert.match(f.note, /Connected right now: Sim101, TDFY0001/);
  assert.equal(f.canCheck, true);
});

test('every known problem has a title and at least one step', () => {
  for (const code of fx.CODES) {
    const f = fx.fixFor(code, ctx);
    assert.ok(f.title && f.steps.length, code);
  }
});

test('an unknown code returns null', () => {
  assert.equal(fx.fixFor('nope', ctx), null);
});

test('a support question finds its fix', () => {
  assert.equal(fx.codeForQuestion('why is ninjatrader not connected?'), 'nt8-account-noconnection');
  assert.equal(fx.codeForQuestion("the app can't reach ninjatrader"), 'nt8-unreachable');
  assert.equal(fx.codeForQuestion('ninjatrader closes right after I log in'), 'nt8-closes');
  assert.equal(fx.codeForQuestion("my balance doesn't match ninjatrader"), 'balance-mismatch');
  assert.equal(fx.codeForQuestion('size guard blind, what do I do'), 'positions-blind');
  assert.equal(fx.codeForQuestion('should I go long here'), null);
});

test('a chat answer uses the live problem when it matches, and says when all is well', () => {
  const live = fx.answerFor("why isn't ninjatrader connected", { ...ctx, liveCode: 'nt8-account-noconnection' });
  assert.match(live, /Right now: your LFE0…0001 account shows NoConnection/);
  const ok = fx.answerFor("why isn't ninjatrader connected", { ...ctx, liveCode: null, connection: 'Connected' });
  assert.match(ok, /connected right now/i);
});

// Server and screen wiring, from the source text.
const fs = require('node:fs');
const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const WS = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/live-ws.js'), 'utf8');
const TH = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-thread.jsx'), 'utf8');
test('the status carries the fix, and a solved problem names the card to turn green', () => {
  assert.match(SRC, /broadcast\(\{ type: 'nt8-status', problem: p, code: now\.code, fix: now\.fix, resolvedCode: p \? null : nt8LastCode \}\)/);
  assert.match(SRC, /case 'fix-check':/);
});
test('support questions are answered from the library before any AI, in every mode', () => {
  // One brain, Phase H (2026-11-26): only the safety message (maru.test.js) comes before them; still ahead of any AI.
  assert.match(SRC, /case 'jessi-chat-send':  if \(replySafetyIfNeeded\(ws, msg, 'jessi-chat-done'\)\) break; if \(replySupportIfAsked\(ws, msg, 'jessi-chat-done'\)\) break;/);
  assert.match(SRC, /case 'scalper-chat-send': if \(replySafetyIfNeeded\(ws, msg, 'scalper-done'\)\) break; if \(replySupportIfAsked\(ws, msg, 'scalper-done'\)\) break;/);
});
test('the screen shows one card per problem, updated in place, with Check again', () => {
  assert.match(WS, /thread\(\{ id: 'fix-' \+ code,/);
  assert.match(TH, /function PPFixCard/);
  assert.match(TH, /Check again/);
});
