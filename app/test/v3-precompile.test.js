'use strict';
// Stage 3 E4a (2026-11-29): screens compiled at image build time are served without Babel; anything not in the
// folder still compiles as before. Each check runs in a fresh node process because the cache folder and the
// loaded Babel are per process.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const app = path.join(__dirname, '..');
const repo = path.join(app, '..');
const SCRIPT = path.join(app, 'scripts', 'v3-precompile.js');
const COMPILE = path.join(app, 'core', 'v3-compile.js');
const KIT = path.join(app, 'renderer', 'design', 'ui_kits', 'payoutpartner');

function child(code, env) {
  const r = spawnSync(process.execPath, ['-e', code], { env: Object.assign({}, process.env, env), encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}
const babelLoaded = 'Object.keys(require.cache).some((k) => k.endsWith("babel.min.js"))';

let cache;
test.before(() => {
  cache = fs.mkdtempSync(path.join(os.tmpdir(), 'v3pre-'));
  const r = spawnSync(process.execPath, [SCRIPT, cache], { encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /screens compiled into/);
});
test.after(() => { try { fs.rmSync(cache, { recursive: true, force: true }); } catch (e) {} });

test('every screen the live page loads is in the folder', () => {
  const html = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
  const n = [...html.matchAll(/type="text\/babel"/g)].length;
  assert.ok(n > 20, 'setup: the page has its screens');
  assert.ok(fs.readdirSync(cache).filter((f) => f.endsWith('.js')).length >= n);
});

test('a precompiled page is served without loading Babel', () => {
  const out = child(
    'const v3 = require(' + JSON.stringify(COMPILE) + '); const fs = require("fs");'
    + 'const html = v3.optimizePage(fs.readFileSync(' + JSON.stringify(path.join(KIT, 'Workspace live.html')) + ', "utf8"), ' + JSON.stringify(KIT) + ');'
    + 'const one = v3.compileFile(' + JSON.stringify(path.join(KIT, 'v3-desk.jsx')) + ');'
    + 'console.log(JSON.stringify({ babel: ' + babelLoaded + ', dir: v3.CACHE_DIR, ok: !html.includes("text/babel"), len: one.code.length }));',
    { PP_V3_CACHE: cache });
  assert.strictEqual(out.dir, cache);
  assert.strictEqual(out.ok, true);
  assert.ok(out.len > 0);
  assert.strictEqual(out.babel, false, 'Babel was loaded although every screen was precompiled');
});

test('a changed file still compiles and joins the folder', () => {
  const src = 'function Fresh() { return <div>' + Date.now() + '</div>; }';
  const out = child(
    'const v3 = require(' + JSON.stringify(COMPILE) + ');'
    + 'const r = v3.compileSource(' + JSON.stringify(src) + ');'
    + 'console.log(JSON.stringify({ babel: ' + babelLoaded + ', key: r.key, code: r.code }));',
    { PP_V3_CACHE: cache });
  assert.strictEqual(out.babel, true);
  assert.match(out.code, /React\.createElement\("div"/);
  assert.ok(fs.existsSync(path.join(cache, out.key + '.js')));
});

test('without PP_V3_CACHE the cache stays in the temp folder', () => {
  const env = Object.assign({}, process.env); delete env.PP_V3_CACHE;
  const r = spawnSync(process.execPath, ['-e', 'console.log(require(' + JSON.stringify(COMPILE) + ').CACHE_DIR)'], { env, encoding: 'utf8' });
  assert.strictEqual(r.stdout.trim(), path.join(os.tmpdir(), 'payoutpartner-v3-cache'));
});

test('the Railway image precompiles after the app is copied in and points the server at it', () => {
  const df = fs.readFileSync(path.join(repo, 'cloud', 'desk', 'Dockerfile.railway'), 'utf8');
  const copyApp = df.indexOf('COPY app ./app');
  const run = df.indexOf('node app/scripts/v3-precompile.js /desk/v3-cache');
  assert.ok(copyApp > 0 && run > copyApp, 'precompile must run after COPY app');
  assert.match(df, /chown -R node:node \/desk\/v3-cache/);
  assert.match(df, /PP_V3_CACHE=\/desk\/v3-cache/);
});
