'use strict';
// A watchdog may only guard a session a human started (2026-10-05).
//
// It used to run from the Windows Startup folder, so every logon produced a
// supervisor for an app nobody had asked for: it found :7433 unreachable,
// popped a modal, and launched the whole trading stack on a machine Anoop was
// using for something else. These assertions pin the three conditions that
// make it a supervisor again rather than a starter.
//
// Source-asserting, like the other wiring tests here: watchdog.js runs its poll
// loop on require, so it cannot be imported into a test process.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
const WATCHDOG = fs.readFileSync(path.join(APP, 'watchdog.js'), 'utf8');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const LAUNCHER = fs.readFileSync(path.join(APP, '..', 'START PAYOUTPARTNER.bat'), 'utf8');

test('the watchdog will not alert or relaunch before it has seen the server healthy', () => {
  assert.match(WATCHDOG, /if \(!everHealthy\)/,
    'the never-seen-healthy branch is what stops a logon watchdog starting the app');
  const gate = WATCHDOG.indexOf('if (!everHealthy)');
  const alert = WATCHDOG.indexOf('alertWindows(msg)');
  assert.ok(gate !== -1 && alert !== -1 && gate < alert,
    'the gate must come BEFORE the alert/relaunch, or the modal still fires');
});

test('a deliberate stop stands the watchdog down instead of relaunching', () => {
  assert.match(WATCHDOG, /stoppedOnPurpose\(\)/);
  // Existence alone would let yesterday's shutdown suppress today's crash.
  assert.match(WATCHDOG, /at >= lastHealthyAt/,
    'the marker only counts if it post-dates the last healthy reading');
});

test('server.js writes the stop marker on every human-initiated stop, and clears it at boot', () => {
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    assert.match(SERVER, new RegExp(`process\\.on\\('${sig}', \\(\\) => shutdown\\('${sig}'\\)\\)`),
      `${sig} must route through shutdown() — a close that skips it reads as a crash`);
  }
  assert.match(SERVER, /server-stopped\.json'\),\s*\n?\s*JSON\.stringify\(\{ at: Date\.now\(\)/,
    'shutdown() writes the marker');
  assert.match(SERVER, /unlinkSync\(path\.join\(LOG_DIR, 'server-stopped\.json'\)\)/,
    'and boot clears it, or a stale marker would suppress a real relaunch');
});

test('the launcher is what starts the watchdog — nothing starts it at logon', () => {
  assert.match(LAUNCHER, /watchdog-hidden\.vbs/,
    'starting the app is the only evidence the app is wanted');
});
