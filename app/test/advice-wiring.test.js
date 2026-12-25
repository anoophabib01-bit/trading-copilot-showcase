'use strict';
// ── advice-wiring.test.js (2026-09-24) ─────────────────────────────────────
// P0 + P1 end-to-end at the source level: Telegram is token-driven, the
// protection events reach chat + push, and the "did the advice hold" grader is
// wired from THE LOOP through the day review.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const ws = fs.readFileSync(path.join(APP, 'renderer', 'ws-client.js'), 'utf8');
const ui = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const armed = fs.readFileSync(path.join(APP, 'armed-detectors.js'), 'utf8');

test('Telegram is token-driven, not a hardcoded flag (P0)', () => {
  assert.ok(srv.includes("String((loadConfig() || {}).telegramBotToken || '').trim()"), 'the enable flag must read the token');
  assert.ok(!srv.includes('const TELEGRAM_ENABLED = false;'), 'the hardcoded OFF must be gone');
});

test('protection events now push to Telegram (P0)', () => {
  const i = srv.indexOf("type: 'stop-hit'");
  assert.ok(srv.slice(i, i + 1200).includes('telegramBot.notify'), 'stop-hit must notify');
  assert.ok(srv.includes("type: 'take-profit'") && srv.includes('telegramBot.notify'), 'take-profit must notify');
  assert.ok(srv.includes("type: 'position-protection'") && srv.includes('telegramBot.notify'), 'position-protection must notify');
});

test('the protection broadcasts reach chat (P0)', () => {
  for (const t of ['stop-hit', 'take-profit', 'position-protection', 'panel-repair-recovered', 'tv-broker-selfheal']) {
    assert.ok(ws.includes("case '" + t + "':"), t + ' has no ws-client case');
  }
  assert.ok(ui.includes('function renderProtectionEvent('), 'renderProtectionEvent missing');
});

test('THE LOOP records its checkable decision (P1)', () => {
  assert.ok(srv.includes("recordLoopAdvice(outText, 'loop')"), 'the LOOP onDone must record the decision');
  assert.ok(srv.includes("require('./advice-grader')"), 'advice-grader not required');
  assert.ok(srv.includes("require('./advice-store')"), 'advice-store not required');
});

test('the grader runs at day rollover and folds into the day review (P1)', () => {
  assert.ok(srv.includes('runAdviceGrade()'), 'the grader is never invoked');
  assert.ok(srv.includes('advice: adviceOutcomes'), 'the outcomes must reach the day-coach counts');
  assert.ok(ui.includes("case 'advice-outcome':") || ws.includes("case 'advice-outcome':"), 'the outcome broadcast has no listener');
});

test('armed lessons distinguish "still recurs" from "possibly fixed" (P1)', () => {
  assert.ok(armed.includes('recurring'), 'the recurring flag is missing');
  assert.ok(armed.includes('CONDITION STILL RECURS'), 'the enriched summary is missing');
  assert.ok(armed.includes('possibly fixed'), 'a fired-but-dormant lesson must say so');
});

// ── the grader extension: habits + week commitments ─────────────────────────
test('the day battery habits are recorded as checkable advice', () => {
  assert.ok(srv.includes('recordHabitAdvice'), 'recordHabitAdvice missing');
  assert.ok(srv.includes("recordHabitAdvice('repeat_habit'"), 'repeat_habit is never recorded');
  assert.ok(srv.includes("recordHabitAdvice('stop_habit'"), 'stop_habit is never recorded');
});

test('the day facts carry the habit proxies', () => {
  const i = srv.indexOf('function todayAdviceFacts(');
  const block = srv.slice(i, i + 2200);
  for (const p of ['skippedWinners', 'exitedEarlyWinners', 'overCapCount', 'givebackUsd']) {
    assert.ok(block.includes(p), p + ' is missing from the graded facts');
  }
});

test('week commitments are recorded into the advice ledger at freeze', () => {
  assert.ok(srv.includes('recordCommitmentAdvice'), 'recordCommitmentAdvice missing');
  assert.ok(srv.includes('recordCommitmentAdvice(weekGrade)'), 'the week freeze never records its grade');
  assert.ok(srv.includes("kind: 'commitment'"), 'commitment checks must be tagged for the ledger');
});

// ── LOOP_CLOSURE_PLAN T2/T3: the remaining two captures ────────────────────
test('post-session and scalper coaching are recorded into the advice ledger (T2)', () => {
  assert.ok(srv.includes("recordLoopAdvice(outText, 'post-session')"), 'the post-session review must record its one fix');
  assert.ok(srv.includes("recordLoopAdvice(fullText, 'scalper')"), 'the scalper must record its coaching');
  assert.ok(srv.includes("recordLoopAdvice(outText, 'loop')"), 'the LOOP call site must pass its source explicitly');
  assert.ok(srv.includes('function recordLoopAdvice(text, source)'), 'recordLoopAdvice must take a source parameter');
  assert.ok(srv.includes('checkable: false'), 'unparseable advice must still be appended, stamped uncheckable');
});

test('the Judge verdict is captured now and deferred for later scoring (T3)', () => {
  assert.ok(srv.includes('recordVerdictAdvice'), 'the verdict capture helper is missing');
  assert.ok(srv.includes("kind: 'verdict'"), 'verdict records must be tagged');
  assert.ok(srv.includes("source: 'judge'"), 'verdict records must carry their source');
  assert.ok(srv.includes('deferred: true'), 'verdict records must be written pre-graded + deferred');
  assert.ok(srv.includes('recordVerdictAdvice(outText, symbol, lastPrice)'), 'the capture site must pass symbol + last price');
});
