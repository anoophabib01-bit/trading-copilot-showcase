'use strict';
// ── every script the page asks for must actually be served ──────────────────
//
// THE BUG THIS EXISTS FOR, which has now happened twice.
//
// renderer/index.html loads some modules that live in app/ rather than
// app/renderer/, and it writes them as `<script src="../mind-log.js">`. That
// path looks right on disk and is not: a browser normalises "/../x.js" to
// "/x.js" BEFORE the request is sent, so the server receives a request for
// "/x.js", searches renderer/, and returns 404.
//
// It was found the first time in 2026-08-27 — window.MindLog,
// window.ArmedDetectors and window.JournalNotes were silently undefined, and the
// Mind tab, the watchlist and the Journal scorecard rendered nothing. The fix was
// SHARED_ROOT_MODULES in server.js: an allowlist of basenames resolved out of
// app/ instead of renderer/.
//
// It happened AGAIN, unnoticed, when four more such tags were added without
// extending that allowlist: ../day-plan.js, ../position-protection.js,
// ../accounts-index.js and ../prop-firm-doctrine.js all 404'd for weeks. Every
// consumer in app.js guards with `if (window.X && ...)` or reads
// `const DP = window.DayPlan` and checks it, so nothing threw and nothing logged.
// The eval-plan/satisfaction HUD, the auto-protection resolver display, the
// accounts index and the prop-firm doctrine panel simply rendered nothing.
//
// WHY A UNIT TEST AND NOT JUST THE FIX. This class is invisible to every check
// this repo runs: `node --check` passes, the server starts cleanly, no exception
// is thrown, and the module files themselves are present and correct on disk.
// Only fetching the page over HTTP from a running server catches it
// (TRUST-PROTOCOL Rule 2). That is not something the suite can do, so the suite
// asserts the INVARIANT instead: every parent-relative script tag in index.html
// must be a basename the server is willing to resolve out of app/.
//
// Adding a `<script src="../new-thing.js">` without touching SHARED_ROOT_MODULES
// is now a red test rather than a blank panel.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(APP, 'renderer', 'index.html'), 'utf8');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

/** The basenames server.js will resolve out of app/ rather than app/renderer/. */
function allowlist() {
  const m = SERVER.match(/const SHARED_ROOT_MODULES = \[([\s\S]*?)\];/);
  assert.ok(m, 'server.js must declare SHARED_ROOT_MODULES');
  return (m[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1));
}

/** Every <script src> in index.html, in document order. */
function scriptSrcs() {
  return (INDEX.match(/<script\s+src="([^"]+)"/g) || [])
    .map((t) => t.replace(/<script\s+src="/, '').replace(/"$/, ''));
}

test('every parent-relative script tag is in SHARED_ROOT_MODULES', () => {
  const allowed = new Set(allowlist());
  const missing = scriptSrcs()
    .filter((s) => s.startsWith('../'))
    .map((s) => path.basename(s))
    .filter((base) => !allowed.has(base));

  assert.deepStrictEqual(missing, [],
    'index.html asks for these from app/, but server.js will not serve them: '
    + missing.join(', ') + '. A browser normalises "/../x.js" to "/x.js" before '
    + 'sending, so each one 404s and its window global is silently undefined. '
    + 'Add the basename to SHARED_ROOT_MODULES in server.js.');
});

test('every script tag resolves to a real file on disk', () => {
  const missing = [];
  for (const src of scriptSrcs()) {
    if (/^https?:/.test(src)) continue;
    const base = path.basename(src);
    const candidates = [
      path.join(APP, 'renderer', src),
      path.join(APP, 'renderer', base),
      path.join(APP, base),
      path.join(APP, 'core', base),
    ];
    if (!candidates.some((c) => fs.existsSync(c))) missing.push(src);
  }
  assert.deepStrictEqual(missing, [], 'index.html references missing file(s): ' + missing.join(', '));
});

test('nothing in SHARED_ROOT_MODULES would expose a non-renderer file', () => {
  // The allowlist exists instead of "serve any app/*.js by basename" precisely so
  // that server.js, rules.json and the config files stay unreachable. Guard that.
  for (const base of allowlist()) {
    assert.ok(base.endsWith('.js'), base + ' must be a .js module');
    assert.ok(!['server.js', 'rules.json', 'package.json'].includes(base),
      base + ' must never be servable to the page');
    assert.ok(fs.existsSync(path.join(APP, base)),
      base + ' is allowlisted but does not exist in app/');
  }
});

test('each app/ module the page loads assigns itself to a browser global', () => {
  // Being served is necessary but not sufficient: a module that never touches
  // `window`/`root` is still undefined in the page after a 200. Checked by shape,
  // since these use the UMD `root.X = factory()` form with root = self.
  const offenders = [];
  for (const base of allowlist()) {
    const src = fs.readFileSync(path.join(APP, base), 'utf8');
    const assigns = /\broot\.[A-Za-z_$][\w$]*\s*=/.test(src)
      || /\bwindow\.[A-Za-z_$][\w$]*\s*=/.test(src)
      || /\bglobalThis\.[A-Za-z_$][\w$]*\s*=/.test(src);
    if (!assigns) offenders.push(base);
  }
  assert.deepStrictEqual(offenders, [],
    'these are served to the page but never attach to a global, so window.X stays '
    + 'undefined even on a 200: ' + offenders.join(', '));
});

test('the four modules found broken on 2026-10-02 stay allowlisted', () => {
  // Named explicitly: this is a regression guard, and the general assertions above
  // would also pass if someone deleted the tags rather than fixing the serving.
  const allowed = new Set(allowlist());
  for (const base of ['position-protection.js', 'accounts-index.js',
                      'prop-firm-doctrine.js', 'mind-log.js', 'armed-detectors.js',
                      'journal-notes.js']) {
    assert.ok(allowed.has(base), base + ' must stay in SHARED_ROOT_MODULES');
  }
});
