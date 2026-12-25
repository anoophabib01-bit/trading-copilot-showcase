'use strict';
/* ── renderer-parses.test.js ───────────────────────────────────────────────
 * Every browser script in renderer/ must PARSE.
 *
 * 2026-10-19: app.js carried an unbalanced paren (a missing ')' in
 * renderOvernightScan, introduced 2026-10-12 by commit 68c8921b). A syntax
 * error is not a local fault — the browser discards the WHOLE file, so every
 * global it defines is gone: switchTab, the tab strip, the status chips, the
 * WS wiring. The app looked alive, rendered its last server-pushed content,
 * and answered no click. It stayed that way for a week because nothing in the
 * suite ever parsed the renderer — the tests only ever required() the pure
 * modules, and the renderer is loaded by a <script> tag, never by node.
 *
 * This test is the cheapest possible guard against that whole class: it does
 * not assert behaviour, only that each file is syntactically loadable.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, '..', 'renderer');

const files = fs.readdirSync(DIR)
  .filter(f => f.endsWith('.js'))          // .bak-* and .tmp are excluded by this
  .sort();

test('renderer/ has scripts to check', () => {
  assert.ok(files.length > 5, 'expected the renderer directory to hold its scripts');
});

for (const f of files) {
  test(`renderer/${f} parses`, () => {
    try {
      execFileSync(process.execPath, ['--check', path.join(DIR, f)], { stdio: 'pipe' });
    } catch (e) {
      const out = String((e.stderr || '') + (e.stdout || ''));
      assert.fail(`renderer/${f} is not parseable — the browser would discard the entire file:\n${out}`);
    }
  });
}
