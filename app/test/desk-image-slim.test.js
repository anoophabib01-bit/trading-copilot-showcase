'use strict';
// Stage 3 step 0 (2026-11-29): the cloud desk image leaves out files the desk never serves. This reads the real
// .dockerignore with Docker's rules (last matching pattern wins; a pattern that matches a folder covers what is
// inside it) and checks both halves: the dropped files are out, and everything the live page loads is still in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const KIT_REL = 'app/renderer/design/ui_kits/payoutpartner';
const KIT = path.join(repo, KIT_REL);

function toRegex(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      re += '.*'; i++;
      if (pattern[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

function rules() {
  return fs.readFileSync(path.join(repo, '.dockerignore'), 'utf8').split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const keep = l.startsWith('!');
      const p = (keep ? l.slice(1) : l).replace(/^\/+/, '').replace(/\/+$/, '');
      return { keep, re: toRegex(p) };
    });
}

function inImage(rel) {
  const parts = rel.split('/');
  const paths = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
  let excluded = false;
  for (const r of rules()) {
    if (paths.some((p) => r.re.test(p))) excluded = !r.keep;
  }
  return !excluded;
}

test('the matcher follows Docker: allow-list in, then exclusions out', () => {
  assert.ok(inImage('app/server.js'));
  assert.ok(!inImage('app/rules.json'));
  assert.ok(!inImage('app/node_modules/ws/index.js'));
  assert.ok(!inImage('DATA/accounts.json'));
  assert.ok(inImage('cloud/desk/entry.sh'));
  assert.ok(!inImage('cloud/desk/proxy.test.js'));
});

test('files the cloud desk never serves stay out of the image', () => {
  const out = [
    'app/renderer/design/Design.zip.zip',
    'app/renderer/app.js',
    'app/renderer/index.html',
    KIT_REL + '/Admin.html',
    KIT_REL + '/Admin live.html',
    KIT_REL + '/NinjaTrader.html',
    KIT_REL + '/Onboarding.html',
    KIT_REL + '/Workspace v3.html',
    KIT_REL + '/index.html',
    'app/Create Desktop Shortcut.bat',
  ];
  for (const f of fs.readdirSync(path.join(repo, 'app'))) if (f.endsWith('.md')) out.push('app/' + f);
  assert.ok(out.some((f) => f.endsWith('.md')), 'setup: app/ has planning .md files');
  for (const f of out) {
    assert.ok(fs.existsSync(path.join(repo, f)), 'setup: ' + f + ' exists in the repo');
    assert.ok(!inImage(f), f + ' should be left out of the desk image');
  }
});

// Where server.js finds a page script: relative to the page, or for "/x.js" renderer/x.js, else app/x.js,
// else app/core/x.js (the static handler's fallbacks).
function resolveSrc(src) {
  if (src.startsWith('/')) {
    const base = src.slice(1);
    for (const dir of ['app/renderer', 'app', 'app/core']) {
      if (fs.existsSync(path.join(repo, dir, base))) return dir + '/' + base;
    }
    return null;
  }
  const abs = path.join(KIT, src);
  return path.relative(repo, abs).split(path.sep).join('/');
}

test('everything "Workspace live.html" loads is still in the image', () => {
  assert.ok(inImage(KIT_REL + '/Workspace live.html'));
  const html = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
  const srcs = [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map((m) => m[1]).filter((s) => !/^[a-z]+:/i.test(s));
  for (const must of ['zone-time.js', 'desk-frame.js', 'live-data.js', 'last-place.js', 'v3-desk.jsx', '../../vendor/babel.min.js']) {
    assert.ok(srcs.includes(must), 'setup: the page loads ' + must);
  }
  for (const src of srcs) {
    const rel = resolveSrc(src);
    assert.ok(rel && fs.existsSync(path.join(repo, rel)), src + ' resolves to a real file');
    assert.ok(inImage(rel), rel + ' is loaded by Workspace live.html but left out of the image');
  }
  // the build-time compile step (Dockerfile.railway runs it) and its compiler
  assert.ok(inImage('app/scripts/v3-precompile.js'));
  assert.ok(inImage('app/core/v3-compile.js'));
  // the production React builds the compiled page switches to
  for (const f of ['react.production.min.js', 'react-dom.production.min.js']) {
    assert.ok(inImage('app/renderer/design/vendor/' + f), f);
  }
});
