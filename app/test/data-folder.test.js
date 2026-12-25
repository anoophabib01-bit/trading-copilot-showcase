'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const df = require('../data-folder');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp-df-'));
function seed(dir) {
  fs.mkdirSync(path.join(dir, 'accounts', 's1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'accounts', 's1', 'day_trades.json'), JSON.stringify({ '2026-11-03': [{ pnl: -26 }] }));
  fs.mkdirSync(path.join(dir, 'chat_archive'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'chat_archive', '2026-11-03.jsonl'), '{"role":"user","text":"hi"}\n');
  fs.writeFileSync(path.join(dir, 'token-usage.jsonl'), '{}\n');
}

test('the suggested folder is in Documents, not the program folder', () => {
  assert.match(df.suggestedFolder(), /Documents[\\/]PayoutPartner Data$/);
});

test('a new writable folder passes and is created', () => {
  const d = path.join(tmp(), 'new place');
  const r = df.checkFolder(d, { installDir: tmp() });
  assert.equal(r.ok, true);
  assert.equal(r.hasAppData, false);
  assert.ok(fs.existsSync(d));
});

test('a relative path, the program folder and a folder inside it are refused', () => {
  const install = tmp();
  assert.match(df.checkFolder('relative\\x', { installDir: install }).reason, /full path/i);
  assert.match(df.checkFolder(install, { installDir: install }).reason, /program folder/i);
  assert.match(df.checkFolder(path.join(install, 'DATA'), { installDir: install }).reason, /program folder/i);
});

test('a folder that already holds PayoutPartner data is recognised', () => {
  const d = tmp(); seed(d);
  assert.equal(df.checkFolder(d, { installDir: tmp() }).hasAppData, true);
});

test('a move copies everything and proves the copy matches', () => {
  const src = tmp(), dst = path.join(tmp(), 'moved'); seed(src);
  const r = df.copyVerified(src, dst);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.files, 3);
  assert.ok(r.bytes > 0);
  assert.equal(fs.readFileSync(path.join(dst, 'accounts', 's1', 'day_trades.json'), 'utf8'), fs.readFileSync(path.join(src, 'accounts', 's1', 'day_trades.json'), 'utf8'));
  assert.ok(fs.existsSync(path.join(src, 'token-usage.jsonl')), 'the old folder is kept');
});

test('a move never overwrites a folder that already has data, or goes inside itself', () => {
  const src = tmp(); seed(src);
  const full = tmp(); seed(full);
  assert.match(df.copyVerified(src, full).reason, /already has PayoutPartner data/i);
  assert.match(df.copyVerified(src, path.join(src, 'sub')).reason, /inside/i);
  assert.match(df.copyVerified(src, src).reason, /same folder/i);
});

test('a copy that does not match is reported, not trusted', () => {
  const src = tmp(), dst = tmp(); seed(src);
  df.copyTree(src, dst);
  fs.writeFileSync(path.join(dst, 'token-usage.jsonl'), 'changed');
  const v = df.verifyTree(src, dst);
  assert.equal(v.ok, false);
  assert.match(v.reason, /token-usage\.jsonl/);
});

// Server wiring, from the source text.
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const block = SRC.slice(SRC.indexOf("case 'data-folder-set':"), SRC.indexOf("case 'data-folder-keep':"));

test('a launcher-fixed folder cannot be changed from the screen', () => {
  assert.ok(block.indexOf('pinnedByLauncher') < block.indexOf('checkFolder'));
});

test('a move only runs while flat, and switches only after a verified copy', () => {
  assert.ok(block.indexOf('flatForDataMove()') < block.indexOf('copyVerified'));
  assert.ok(block.indexOf('copyVerified') < block.indexOf('saveConfig'));
  assert.match(block, /if \(!r\.ok\) \{ fail\(r\.reason\); break; \}/);
});

test('an unwritable folder is no longer silent', () => {
  assert.match(SRC, /DATA_DIR_PROBLEM = `Your data folder/);
  assert.match(SRC, /problem: DATA_DIR_PROBLEM,/);
});

// 2026-11-03: a watchdog relaunch racing a normal start left a hidden second copy alive.
test('a second copy that cannot get its port exits instead of running hidden', () => {
  const h = SRC.slice(SRC.indexOf("process.on('uncaughtException'"), SRC.indexOf("process.on('uncaughtException'") + 600);
  assert.match(h, /if \(err && err\.code === 'EADDRINUSE'\) \{[\s\S]*process\.exit\(0\);/);
});
