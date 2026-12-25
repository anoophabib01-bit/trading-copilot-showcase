'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { optimizePage, compileSource } = require('../core/v3-compile');
const { redact } = require('../core/perf-log');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const page = () => optimizePage(read('Workspace live.html'), KIT);

test('the served V3 page has no browser compiler and uses production React', () => {
  const html = page();
  assert.ok(!html.includes('babel.min.js'));
  assert.ok(!html.includes('text/babel'));
  assert.ok(!html.includes('.development.js'));
  assert.match(html, /react\.production\.min\.js\?v=[0-9a-f]{12}"/);
  assert.match(html, /tweaks-panel\.jsx\?c=[0-9a-f]{12}"/);
});

test('production React files are present and match the development version', () => {
  const vendor = path.join(KIT, '..', '..', 'vendor');
  const version = /ReactVersion = '([^']+)'/.exec(fs.readFileSync(path.join(vendor, 'react.development.js'), 'utf8'))[1];
  assert.ok(fs.readFileSync(path.join(vendor, 'react.production.min.js'), 'utf8').includes(version));
  assert.ok(fs.readFileSync(path.join(vendor, 'react-dom.production.min.js'), 'utf8').includes(version));
});

test('every compiled screen is valid JavaScript and no two share a top-level const', () => {
  const seen = {};
  for (const m of read('Workspace live.html').matchAll(/type="text\/babel" src="([^"]+)"/g)) {
    const { code } = compileSource(read(m[1]));
    new vm.Script(code, { filename: m[1] });
    for (const d of code.matchAll(/^(?:const|let|class) ([A-Za-z_$][\w$]*)/gm)) {
      assert.ok(!seen[d[1]], d[1] + ' is declared in both ' + seen[d[1]] + ' and ' + m[1]);
      seen[d[1]] = m[1];
    }
  }
});

test('a broken screen makes the compile fail, so the server keeps the Babel page', () => {
  assert.throws(() => compileSource('function ( {'));
});

test('the loading skeleton sits inside root, ahead of the scripts', () => {
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('class="pp-sk"') < html.indexOf('live-data.js'));
  assert.ok(html.indexOf('id="root"') < html.indexOf('class="pp-sk"'));
});

test('a new install does not crash V3 on missing accounts or terms', () => {
  assert.match(read('Workspace live.html'), /PP\.accounts\[0\]\|\|\{name:'No account yet'/);
  assert.match(read('v2-left.jsx'), /PP\.terms\['50K'\]\|\|\{start:0/);
});

test('window exports in the daily file only name things that exist', () => {
  const src = read('v3-daily.jsx');
  const names = /Object\.assign\(window,\{([^}]+)\}\)/.exec(src)[1].split(',');
  for (const n of names) assert.match(src, new RegExp('(?:function|const) ' + n + '\\b'), n);
});

test('slow-request log never prints the session token', () => {
  assert.strictEqual(redact('/api/pp-state?t=secret'), '/api/pp-state');
});
