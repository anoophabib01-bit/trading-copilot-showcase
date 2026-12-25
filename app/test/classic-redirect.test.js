// node --test test/classic-redirect.test.js
// Cloud desk: the classic renderer (owner's old UI, names him) is never served to a customer.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { classicRedirect } = require('../classic-redirect');

test('cloud desk: the classic page goes to the new workspace', () => {
  for (const u of ['/', '/index.html', '/INDEX.HTML', '/index.htm']) assert.equal(classicRedirect(u, true), '/live/', u);
});

test('cloud desk: the workspace and the shared scripts it loads are still served', () => {
  for (const u of ['/live/', '/live/ui_kits/payoutpartner/Workspace%20live.html', '/size-words.js', '/checklist-logic.js', '/api/pp-state', '/healthz'])
    assert.equal(classicRedirect(u, true), null, u);
});

test('owner app: nothing is redirected', () => {
  for (const u of ['/', '/index.html']) assert.equal(classicRedirect(u, false), null, u);
});

test('server: the redirect runs on the query-free path, gated on CLOUD_DESK, before static files', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const wire = src.indexOf('const to = classicRedirect(url, CLOUD_DESK); if (to) { res.writeHead(302, { Location: to }); return res.end(); }');
  assert.ok(wire > 0);
  assert.ok(wire < src.indexOf("let filePath = sec.containedPath(path.join(__dirname, 'renderer'), url);"));
  assert.ok(wire > src.indexOf("let url = req.url.split('?')[0];"));
});

test('the classic page still names the owner, which is why it is redirected', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8'), /Anoop/);
});
