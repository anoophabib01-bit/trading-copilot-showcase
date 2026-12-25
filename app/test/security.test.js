'use strict';
// Tests for app/security.js — the primitives that close the 2026-10-31 findings.
// Run: cd app && node --test test/security.test.js
//
// These are pure-function tests on purpose: they pin the DECISIONS (which config
// keys are secret, what counts as a local origin, where containment stops) so a
// later refactor cannot quietly loosen one without a red test.

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const sec = require('../security');

// ── redaction ────────────────────────────────────────────────────────────────
test('isSecretKey flags every credential key this app actually stores', () => {
  const secrets = ['deepseekApiKey', 'geminiApiKey', 'typesafeApiKey',
    'openRouterApiKey', 'telegramBotToken', 'tvPassword', 'tvSec', 'tvCid',
    'api_key', 'clientSecret'];
  for (const k of secrets) assert.strictEqual(sec.isSecretKey(k), true, k + ' should be secret');
});

test('isSecretKey does NOT flag ordinary settings', () => {
  const notSecrets = ['mode', 'edgeVoice', 'tvEnabled', 'disableDeepSeek',
    'disableTokenOpt', 'balance', 'activeSlotId', 'voiceBrain'];
  for (const k of notSecrets) assert.strictEqual(sec.isSecretKey(k), false, k + ' must not be redacted');
});

test('redactConfig removes values but reports presence', () => {
  const cfg = {
    mode: 'eval',
    deepseekApiKey: 'sk-real-key-value',
    geminiApiKey: '',
    telegramBotToken: '123:abc',
  };
  const out = sec.redactConfig(cfg);
  assert.strictEqual(out.mode, 'eval');
  assert.strictEqual(out.deepseekApiKey, sec.REDACTED);
  assert.strictEqual(out.geminiApiKey, '');          // empty stays empty
  assert.strictEqual(out.deepseekApiKeySet, true);
  assert.strictEqual(out.geminiApiKeySet, false);
  assert.strictEqual(out.telegramBotTokenSet, true);
  // The real values must not survive anywhere in the serialised output.
  const json = JSON.stringify(out);
  assert.ok(json.indexOf('sk-real-key-value') === -1, 'deepseek key leaked');
  assert.ok(json.indexOf('123:abc') === -1, 'telegram token leaked');
});

test('redactConfig tolerates junk input', () => {
  assert.deepStrictEqual(sec.redactConfig(null), {});
  assert.deepStrictEqual(sec.redactConfig(undefined), {});
  assert.deepStrictEqual(sec.redactConfig('nope'), {});
});

test('isRedactedValue recognises the placeholder', () => {
  assert.strictEqual(sec.isRedactedValue(sec.REDACTED), true);
  assert.strictEqual(sec.isRedactedValue('sk-real'), false);
  assert.strictEqual(sec.isRedactedValue(''), false);
  assert.strictEqual(sec.isRedactedValue(undefined), false);
});

// ── session token ────────────────────────────────────────────────────────────
test('session token is 64 hex chars and stable within a process', () => {
  const t = sec.getSessionToken();
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.strictEqual(sec.getSessionToken(), t);
});

test('tokenMatches accepts only the exact token', () => {
  const t = sec.getSessionToken();
  assert.strictEqual(sec.tokenMatches(t), true);
  assert.strictEqual(sec.tokenMatches(t.slice(0, -1)), false);
  assert.strictEqual(sec.tokenMatches(t + 'a'), false);
  assert.strictEqual(sec.tokenMatches(''), false);
  assert.strictEqual(sec.tokenMatches(null), false);
  assert.strictEqual(sec.tokenMatches(undefined), false);
});

// ── origin ───────────────────────────────────────────────────────────────────
test('originAllowed accepts the app own origins', () => {
  assert.strictEqual(sec.originAllowed('http://localhost:7533', 7533), true);
  assert.strictEqual(sec.originAllowed('http://127.0.0.1:7533', 7533), true);
});

test('originAllowed REFUSES a foreign site (the critical finding)', () => {
  // This is the exact handshake a malicious page would make.
  assert.strictEqual(sec.originAllowed('https://evil.example.com', 7533), false);
  assert.strictEqual(sec.originAllowed('http://attacker.test', 7533), false);
  // A local origin on the WRONG port must also be refused.
  assert.strictEqual(sec.originAllowed('http://localhost:9999', 7533), false);
  // Sandboxed / file:// pages send the literal string "null".
  assert.strictEqual(sec.originAllowed('null', 7533), false);
});

test('originAllowed allows an absent origin (non-browser local client)', () => {
  assert.strictEqual(sec.originAllowed(undefined, 7533), true);
  assert.strictEqual(sec.originAllowed('', 7533), true);
});

// ── host header (DNS rebinding) ──────────────────────────────────────────────
test('hostAllowed accepts local hosts and rejects a rebinding hostname', () => {
  assert.strictEqual(sec.hostAllowed('localhost:7533', 7533), true);
  assert.strictEqual(sec.hostAllowed('127.0.0.1:7533', 7533), true);
  assert.strictEqual(sec.hostAllowed('evil.example.com', 7533), false);
  assert.strictEqual(sec.hostAllowed('127.0.0.1:1234', 7533), false);
  assert.strictEqual(sec.hostAllowed('', 7533), false);
  assert.strictEqual(sec.hostAllowed(undefined, 7533), false);
});

// ── path containment (the confirmed file-read) ───────────────────────────────
test('containedPath refuses traversal out of the renderer root', () => {
  const root = path.join(__dirname, '..', 'renderer');
  // The exact request that returned the full server.js source.
  assert.strictEqual(sec.containedPath(root, '/../server.js'), null);
  assert.strictEqual(sec.containedPath(root, '/../../.git/config'), null);
  assert.strictEqual(sec.containedPath(root, '/../package.json'), null);
  // Encoded traversal must not slip through either.
  assert.strictEqual(sec.containedPath(root, '/..%2f..%2fserver.js'), null);
  assert.strictEqual(sec.containedPath(root, '/%2e%2e/%2e%2e/server.js'), null);
  // Null bytes are refused outright.
  assert.strictEqual(sec.containedPath(root, '/app.js%00.png'), null);
});

test('containedPath allows ordinary files inside the root', () => {
  const root = path.join(__dirname, '..', 'renderer');
  const ok = sec.containedPath(root, '/app.js');
  assert.ok(ok && ok.endsWith('app.js'));
  const ok2 = sec.containedPath(root, '/design/ui_kits/payoutpartner/live-ws.js');
  assert.ok(ok2 && ok2.indexOf('live-ws.js') !== -1);
});

test('containedPath refuses a sibling directory sharing the prefix', () => {
  // 'renderer2' starts with 'renderer' but is NOT inside it — a substring check
  // would wrongly allow this.
  const root = path.join(__dirname, '..', 'renderer');
  assert.strictEqual(sec.containedPath(root, '/../renderer2/secret.txt'), null);
});

// ── security headers ─────────────────────────────────────────────────────────
test('applySecurityHeaders sets the baseline header set', () => {
  const set = {};
  const fakeRes = { setHeader: (k, v) => { set[k] = v; } };
  sec.applySecurityHeaders(fakeRes);
  assert.strictEqual(set['X-Content-Type-Options'], 'nosniff');
  assert.strictEqual(set['X-Frame-Options'], 'DENY');
  assert.strictEqual(set['Referrer-Policy'], 'no-referrer');
  assert.strictEqual(set['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.strictEqual(set['Cache-Control'], 'no-store');
});

test('applySecurityHeaders honours noStore', () => {
  const set = {};
  sec.applySecurityHeaders({ setHeader: (k, v) => { set[k] = v; } }, { noStore: false });
  assert.strictEqual(set['Cache-Control'], undefined);
});

// ── rate limiter ─────────────────────────────────────────────────────────────
test('rate limiter allows up to max then refuses within the window', () => {
  // Times are relative to real now, because the limiter seeds its window with
  // Date.now() at construction; absolute small numbers would look like "before
  // the window started" and could never roll over.
  const t0 = Date.now();
  const rl = sec.createRateLimiter({ windowMs: 1000, max: 3 });
  assert.strictEqual(rl.allow(t0 + 10), true);
  assert.strictEqual(rl.allow(t0 + 20), true);
  assert.strictEqual(rl.allow(t0 + 30), true);
  assert.strictEqual(rl.allow(t0 + 40), false);   // 4th in the same window
  assert.strictEqual(rl.allow(t0 + 1001), true); // window rolled over
});

test('rate limiter reset clears the count', () => {
  const rl = sec.createRateLimiter({ windowMs: 1000, max: 1 });
  assert.strictEqual(rl.allow(0), true);
  assert.strictEqual(rl.allow(1), false);
  rl.reset();
  assert.strictEqual(rl.allow(2), true);
});

// ── token file ───────────────────────────────────────────────────────────────
test('token file round-trips through disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mnq-sec-'));
  const f = path.join(dir, 'tok');
  assert.strictEqual(sec.writeTokenFile(f), true);
  assert.strictEqual(sec.readTokenFile(f), sec.getSessionToken());
  fs.rmSync(dir, { recursive: true, force: true });
});

test('readTokenFile returns null when the file is absent', () => {
  assert.strictEqual(sec.readTokenFile(path.join(os.tmpdir(), 'definitely-not-here-' + Date.now())), null);
});
// ── screenshotPath (2026-11-10 audit: WS screenshot-get read ANY file) ─────────
// The cloud desk handed a customer an authenticated socket while the process env
// held the Supabase service-role key, so '/proc/self/environ' was one message away.
test('screenshotPath returns a .png that lives in the screenshots dir', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  fs.writeFileSync(path.join(root, 'chart_1.png'), 'x');
  const want = fs.realpathSync(path.join(root, 'chart_1.png'));
  assert.strictEqual(sec.screenshotPath(root, 'screenshots/chart_1.png'), want);
  assert.strictEqual(sec.screenshotPath(root, path.join(root, 'chart_1.png')), want);
  assert.strictEqual(sec.screenshotPath(root, String.raw`C:\anything\screenshots\chart_1.png`), want);
});

test('screenshotPath REFUSES secrets, traversal, non-png and missing files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  fs.writeFileSync(path.join(outside, 'secret.png'), 'x');
  fs.writeFileSync(path.join(root, 'notes.txt'), 'x');
  for (const bad of ['/proc/self/environ', '../config.json', path.join(outside, 'secret.png'),
    'notes.txt', 'missing.png', '', null, undefined, 'a.png\u0000.txt']) {
    // An absolute path outside root is reduced to its basename, which does not exist in root.
    assert.strictEqual(sec.screenshotPath(root, bad), null, String(bad));
  }
});

test('screenshotPath REFUSES a symlink that points out of the screenshots dir', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
  try { fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'evil.png')); }
  catch (e) { t.skip('symlinks need privilege on this host'); return; }
  assert.strictEqual(sec.screenshotPath(root, 'evil.png'), null);
});
