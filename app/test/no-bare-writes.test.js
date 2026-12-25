'use strict';
/* ── no-bare-writes.test.js — no bare fs.writeFileSync on the runtime data path ──
 * Guard test for LOOP_CLOSURE_PLAN.md T1/T4. A whole-file rewrite through a
 * bare fs.writeFileSync truncates first, then writes — a crash mid-write leaves
 * an empty or half-written file. Everything the running app persists must go
 * through atomic-write.js (temp → fsync → rename); see atomic-write.js's header
 * for the incident behind it.
 *
 * Scope: runtime modules only — app/*.js and app/core/*.js. One-off repair and
 * migration scripts (app/scripts/*, app/scratchpad/*) are manual tools and
 * deliberately out of scope.
 *
 * ALLOWLIST — every entry carries its own reason. If a new file must be added,
 * add the reason with it, not just the name.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');

// file -> [{ pattern, why }]. Every writeFileSync occurrence in an allowlisted
// file must match at least one pattern; anything else fails the guard.
const ALLOW = {
  'atomic-write.js': [
    { pattern: /./, why: 'it IS the implementation of the atomic write' },
  ],
  'server.js': [
    { pattern: /Buffer\.from\(raw, 'base64'\)/, why: 'screenshot blob — binary, disposable' },
    { pattern: /String\(Date\.now\(\)\)/, why: 'writability probe — must NOT be atomic, it is testing the very thing' },
    { pattern: /hour-edge\.json/, why: 'hour-edge table — regenerable (T1 follow-up, not a blocker)' },
    { pattern: /h6-status\.json/, why: 'h6 status — regenerable (T1 follow-up, not a blocker)' },
    { pattern: /healthProtocolStatePath\(\)/, why: 'health-protocol state — regenerable (T1 follow-up, not a blocker)' },
    { pattern: /server-stopped\.json/, why: 'stopped marker in logs/ — regenerable (T1 follow-up, not a blocker)' },
  ],
  'local-tts.js': [
    { pattern: /txtPath/, why: 'temp .txt file for Windows SAPI — not a persisted record' },
  ],
  'main.js': [
    { pattern: /./, why: 'Electron shell — separate process, off the data path' },
  ],
  'watchdog.js': [
    { pattern: /HEARTBEAT_FILE/, why: 'separate-process heartbeat file, off the data path' },
  ],
  'account-snapshot.js': [
    { pattern: /_manifest\.json/, why: 'manifest written inside a freshly created snapshot directory' },
  ],
};

test('no bare fs.writeFileSync outside the allowlist (LOOP_CLOSURE_PLAN T1/T4)', () => {
  const dirs = [APP, path.join(APP, 'core')];
  const files = [];
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith('.js') && !f.endsWith('.test.js')) files.push({ dir: d, name: f });
    }
  }
  assert.ok(files.length > 10, 'scan should see the runtime modules');
  const violations = [];
  files.sort((a, b) => a.name.localeCompare(b.name));
  for (const { dir, name: f } of files) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (!line.includes('writeFileSync')) return;
      const rules = ALLOW[f];
      if (!rules) {
        violations.push(f + ':' + (i + 1) + '  bare fs.writeFileSync — route through atomic-write (add to the allowlist ONLY with a reason)');
        return;
      }
      if (!rules.some((r) => r.pattern.test(line))) {
        violations.push(f + ':' + (i + 1) + '  allowlisted file but no listed reason matches this call — update the allowlist: ' + line.trim().slice(0, 90));
      }
    });
  }
  assert.deepEqual(violations, [], 'bare writeFileSync found:\n' + violations.join('\n'));
});
