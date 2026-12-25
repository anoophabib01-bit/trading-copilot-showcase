// node --test test/json-file-cache.test.js
// Per-poll performance (2026-11-18): config, rules.json and the slot stores are read once per file change. A rule
// edit (by the app, by hand, by another process) must still be seen on the very next read.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cache = require('../json-file-cache');
const atomicWrite = require('../atomic-write');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jfc-'));
const countReads = (fn) => {
  const real = fs.readFileSync; let n = 0;
  fs.readFileSync = function (...a) { n++; return real.apply(this, a); };
  try { fn(); } finally { fs.readFileSync = real; }
  return n;
};

test('repeated reads of an unchanged file read the disk once', () => {
  const fp = path.join(tmp(), 'rules.json');
  fs.writeFileSync(fp, JSON.stringify({ sizeCap: 3 }));
  cache.invalidate(fp);
  const n = countReads(() => { for (let i = 0; i < 20; i++) assert.equal(cache.readJson(fp).sizeCap, 3); });
  assert.equal(n, 1);
});

test('every read is a fresh object: a caller that mutates cannot change the next read', () => {
  const fp = path.join(tmp(), 'config.json');
  fs.writeFileSync(fp, JSON.stringify({ mode: 'eval', slots: [1] }));
  const a = cache.readJson(fp); a.mode = 'funded'; a.slots.push(2);
  assert.deepEqual(cache.readJson(fp), { mode: 'eval', slots: [1] });
});

test('a rule edited by hand (another size) is seen on the next read', () => {
  const fp = path.join(tmp(), 'rules.json');
  fs.writeFileSync(fp, JSON.stringify({ sizeCap: 3 }));
  assert.equal(cache.readJson(fp).sizeCap, 3);
  fs.writeFileSync(fp, JSON.stringify({ sizeCap: 12 }));
  assert.equal(cache.readJson(fp).sizeCap, 12);
});

test('a same-size edit with a new modified time is seen on the next read', () => {
  const fp = path.join(tmp(), 'rules.json');
  fs.writeFileSync(fp, JSON.stringify({ sizeCap: 3 }));
  assert.equal(cache.readJson(fp).sizeCap, 3);
  fs.writeFileSync(fp, JSON.stringify({ sizeCap: 4 })); // same byte length
  const t = new Date(Date.now() + 5000); fs.utimesSync(fp, t, t);
  assert.equal(cache.readJson(fp).sizeCap, 4);
});

test('the app\'s own save (atomic write) is seen on the next read, even with the stat unchanged', () => {
  const fp = path.join(tmp(), 'rules.json');
  atomicWrite.writeAtomic(fp, JSON.stringify({ sizeCap: 3 }));
  const st = fs.statSync(fp);
  assert.equal(cache.readJson(fp).sizeCap, 3);
  atomicWrite.writeAtomic(fp, JSON.stringify({ sizeCap: 5 }));
  fs.utimesSync(fp, st.atime, st.mtime); // force the old modified time: only the invalidation can tell
  assert.equal(cache.readJson(fp).sizeCap, 5);
});

test('missing or broken files throw as before, so callers keep their fallbacks', () => {
  const dir = tmp();
  assert.throws(() => cache.readJson(path.join(dir, 'nope.json')), /ENOENT/);
  const fp = path.join(dir, 'bad.json'); fs.writeFileSync(fp, '{ not json');
  assert.throws(() => cache.readJson(fp), SyntaxError);
  fs.writeFileSync(fp, '{"ok":true,"x":1}');
  assert.deepEqual(cache.readJson(fp), { ok: true, x: 1 });
  fs.unlinkSync(fp);
  assert.throws(() => cache.readJson(fp), /ENOENT/); // a deleted file is not served from the cache
});

test('wiring: config, rules, slot stores, lifetime and pp-state read through the cache; atomic writes invalidate', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // CRLF checkouts (autocrlf)
  const server = src('server.js');
  // JI4 (2026-11-20): still read through the cache; the cloud desk's brainMode default is applied to the fresh copy.
  assert.match(server, /function loadConfig\(\) \{\n  try \{\n    const c = jsonFileCache\.readJson\(CONFIG_PATH\);/);
  assert.match(server, /try \{ file = jsonFileCache\.readJson\(RULES_PATH\); if \(CLOUD_DESK\)/);
  assert.match(server, /function dataLoad\(key\) \{\n  if \(!safeDataKey\(key\)\) return null;\n  try \{ return jsonFileCache\.readJson\(dataPathFor\(key\)\); \}/);
  assert.match(src('lifetime-store.js'), /try \{ return jsonFileCache\.readJson\(fp\); \} catch \{ return fallback; \}/);
  assert.match(src('pp-state.js'), /function readJson\(p, dflt\) \{ try \{ return jsonFileCache\.readJson\(p\); \}/);
  assert.match(src('atomic-write.js'), /try \{ return writeAtomicInner\(filePath, data, encoding\); \} finally \{ jsonFileCache\.invalidate\(filePath\); \}/);
});
