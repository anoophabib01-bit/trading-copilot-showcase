'use strict';
// ── session-arming.test.js (2026-09-23) ────────────────────────────────────
// A crash must not be able to disarm the order path. That is the whole point of
// this module, and the failure it prevents is invisible: the app comes back
// looking completely healthy and simply never trades.
//
// The fail-closed cases come first, because the dangerous direction here is
// "a missing or malformed record was read as ARMED".

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const arming = require('../session-arming');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'arming-')); }
function put(dir, content) {
  fs.writeFileSync(path.join(dir, arming.ARMING_FILE), content, 'utf8');
}

// ── 1. FAIL-CLOSED ─────────────────────────────────────────────────────────

test('a MISSING record reads as not armed', () => {
  const d = tmp();
  const a = arming.readArming(d);
  assert.equal(a.liveOrdersEnabled, false);
  assert.equal(a.found, false);
});

test('an unreadable directory does not throw', () => {
  assert.equal(arming.readArming('').liveOrdersEnabled, false);
  assert.equal(arming.readArming(null).liveOrdersEnabled, false);
  assert.equal(arming.readArming(undefined).liveOrdersEnabled, false);
});

test('malformed content reads as not armed, never as a throw', () => {
  for (const bad of ['', '{', 'null', '[]', '"true"', '42', '{"liveOrdersEnabled":}', 'not json at all']) {
    const d = tmp();
    put(d, bad);
    assert.equal(arming.readArming(d).liveOrdersEnabled, false, JSON.stringify(bad));
  }
});

test('the flag must be the BOOLEAN true — every near-miss is not armed', () => {
  // Same discipline as autonomy-modes: a config typo must not arm the order
  // path. This is the single most consequential boolean in the app.
  for (const v of ['"true"', '1', '"yes"', '{}', '[]', '"1"']) {
    const d = tmp();
    put(d, '{"liveOrdersEnabled":' + v + '}');
    assert.equal(arming.readArming(d).liveOrdersEnabled, false, v);
  }
});

// ── 2. THE ARMED CASE ──────────────────────────────────────────────────────

test('a true record is read as armed, with its provenance', () => {
  const d = tmp();
  put(d, JSON.stringify({ liveOrdersEnabled: true, at: '2026-09-22T14:27:40.912Z', pid: 23472 }));
  const a = arming.readArming(d);
  assert.equal(a.liveOrdersEnabled, true);
  assert.equal(a.found, true);
  assert.equal(a.at, '2026-09-22T14:27:40.912Z');
  assert.equal(a.pid, 23472);
});

test('writeArming then readArming round-trips', () => {
  const d = tmp();
  const written = arming.writeArming(d, { liveOrdersEnabled: true, pid: 999 });
  const read = arming.readArming(d);
  assert.equal(read.liveOrdersEnabled, true);
  assert.equal(read.pid, 999);
  assert.equal(written.liveOrdersEnabled, true);
  assert.equal(typeof written.at, 'string');
});

test('writeArming creates the directory if it does not exist', () => {
  const d = path.join(tmp(), 'logs', 'nested');
  arming.writeArming(d, { liveOrdersEnabled: false });
  assert.equal(fs.existsSync(path.join(d, arming.ARMING_FILE)), true);
});

test('writeArming records false for anything that is not strictly true', () => {
  const d = tmp();
  arming.writeArming(d, { liveOrdersEnabled: 'yes' });
  assert.equal(arming.readArming(d).liveOrdersEnabled, false);
});

// ── 3. THE LAUNCHER CHOICE ─────────────────────────────────────────────────

test('armed chooses launch-live.bat, everything else chooses launch.bat', () => {
  assert.equal(arming.launcherFor(true), 'launch-live.bat');
  assert.equal(arming.launcherFor(false), 'launch.bat');
  assert.equal(arming.launcherFor(undefined), 'launch.bat');
  assert.equal(arming.launcherFor('true'), 'launch.bat', 'a string is not the boolean');
  assert.equal(arming.launcherFor(1), 'launch.bat');
});

test('the plan says WHY, so the watchdog log is never silent about it', () => {
  const armed = tmp(); put(armed, '{"liveOrdersEnabled":true}');
  const notArmed = tmp(); put(notArmed, '{"liveOrdersEnabled":false}');
  const missing = tmp();

  assert.equal(arming.relaunchPlan(armed).launcher, 'launch-live.bat');
  assert.match(arming.relaunchPlan(armed).reason, /LIVE ORDERS/);
  assert.equal(arming.relaunchPlan(notArmed).launcher, 'launch.bat');
  assert.match(arming.relaunchPlan(notArmed).reason, /not armed/);
  assert.equal(arming.relaunchPlan(missing).launcher, 'launch.bat');
  assert.match(arming.relaunchPlan(missing).reason, /no arming record/,
    'an absent memory must be visibly the reason, not silently the same as "not armed"');
});

// ── 4. THE WIRING THAT MAKES IT REAL ───────────────────────────────────────

const APP = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');

test('launch-live.bat exists, arms, and delegates to launch.bat', () => {
  const bat = read('launch-live.bat');
  assert.match(bat, /set "TV_ALLOW_LIVE_ORDERS=1"/, 'it must set the flag itself — it does not inherit one');
  assert.match(bat, /call "%~dp0launch\.bat"/, 'and it must run the SAME launch logic, not a copy');
});

test('plain launch.bat still does NOT arm anything', () => {
  // The design keeps holding: which shortcut you double-click is still the only
  // thing that decides. This fix must not have changed that.
  assert.ok(!/TV_ALLOW_LIVE_ORDERS/.test(read('launch.bat')),
    'launch.bat must not set the flag — that is the whole reason launch-live.bat exists');
});

test('the watchdog decides through the module, and its spawn uses the decision', () => {
  const wd = read('watchdog.js');
  assert.match(wd, /sessionArming\.relaunchPlan\(LOG_DIR\)/, 'the watchdog must ask the module');
  assert.match(wd, /const batName = plan\.launcher;/, 'and use its answer');
  assert.match(wd, /'\/D', APP_DIR, batName\]/, 'the spawn must use the chosen file, not a literal');
  assert.match(wd, /require\('\.\/session-arming'\)/, 'and require the real module');
});

test('the watchdog logs which launcher it used and why', () => {
  const wd = read('watchdog.js');
  const i = wd.indexOf('attempting one relaunch via');
  assert.ok(i > 0);
  const block = wd.slice(i, i + 260);
  assert.match(block, /plan\.reason/,
    'the difference between these two launchers is a stopped-out trade versus a naked one — never silence');
});

test('server.js records the arming at boot, from its OWN environment', () => {
  const s = read('server.js');
  assert.match(s, /sessionArming\.writeArming\(LOG_DIR/,
    'only the running process knows how it was started');
  assert.match(s, /liveOrdersEnabled: process\.env\.TV_ALLOW_LIVE_ORDERS === '1'/,
    'and it must read the real flag, not assume');
  assert.match(s, /require\('\.\/session-arming'\)/);
});

test('the arming file lives beside the watchdog heartbeat, so one directory holds cross-process facts', () => {
  const wd = read('watchdog.js');
  assert.match(wd, /const LOG_DIR = process\.env\.MNQ_LOG_DIR \|\| path\.join\(APP_DIR, 'logs'\)/);
  const s = read('server.js');
  assert.ok(s.includes('LOG_DIR'), 'server writes to the same app/logs');
  assert.equal(arming.ARMING_FILE, 'session-arming.json');
});
