'use strict';
// 2026-11-04: cockpit.js set window.PPCockpit to plain data, which overwrote the
// session cockpit component of the same name and left the whole page blank
// (React error #130). A plain script's global must never reuse a component name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');

test('no plain script global shares a name with a screen component', () => {
  const files = fs.readdirSync(DIR);
  const components = new Set();
  for (const f of files.filter((x) => x.endsWith('.jsx'))) {
    for (const m of fs.readFileSync(path.join(DIR, f), 'utf8').matchAll(/^function\s+([A-Z][A-Za-z0-9_]*)\s*\(/gm)) components.add(m[1]);
  }
  assert.ok(components.has('PPCockpit'), 'the scan should see the session cockpit component');
  const clashes = [];
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    for (const m of fs.readFileSync(path.join(DIR, f), 'utf8').matchAll(/\broot\.([A-Z][A-Za-z0-9_]*)\s*=/g)) {
      if (components.has(m[1])) clashes.push(f + ' sets ' + m[1]);
    }
  }
  assert.deepEqual(clashes, []);
});
