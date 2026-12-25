'use strict';
// ── Server-process watchdog (2026-08-19, SEMI_AUTONOMOUS_SYSTEM_PLAN.md item 1) ──
// The server crashed at 20:54 IST one night and stayed dead 15+ hours through
// an entire NY session with nothing telling Anoop. This is a SEPARATE process
// from server.js on purpose — if server.js dies (or the whole node process
// hangs), this must keep polling and alerting rather than dying with it.
//
// Deliberately dependency-free (plain http, child_process, fs — nothing from
// package.json) so it can never fail to start because npm install drifted.
//
// Run it with: watchdog.bat (same directory) — see that file for why it's a
// separate optional launch step, not wired into START PAYOUTPARTNER.bat directly.

const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
// 2026-09-23: which launcher restores an armed session — see its header for why
// a crash must not be allowed to disarm the order path.
const sessionArming = require('./session-arming');

const PORT = Number(process.env.MNQ_PORT) || 7533;
const POLL_MS = 45 * 1000; // 30-60s window per spec; 45s splits the difference
const HEALTH_TIMEOUT_MS = 10 * 1000;
const RELAUNCH_COOLDOWN_MS = 5 * 60 * 1000; // never hammer launch.bat in a crash loop
const APP_DIR = __dirname;
const LOG_DIR = process.env.MNQ_LOG_DIR || path.join(APP_DIR, 'logs');
// ── A WATCHDOG MAY ONLY GUARD A SESSION A HUMAN STARTED (2026-10-05) ────────
// This ran from the Startup folder, so every logon produced a supervisor for an
// app nobody had asked for: it found :7433 unreachable, popped the modal, and
// started a full trading stack on a machine Anoop was using for something else.
// A supervisor that can CREATE the thing it supervises is not a supervisor.
//
// Two conditions now gate the relaunch, and both are evidence rather than
// configuration: the watchdog must have SEEN the server healthy at least once
// (so it is restoring a session, never starting one), and the server must not
// have stopped on purpose (server.js writes the marker on its way out).
const STARTUP_GRACE_MS = 3 * 60 * 1000; // launcher-start -> first healthy reply
const STOP_FILE = path.join(LOG_DIR, 'server-stopped.json');

let lastRelaunchAt = 0;
let everHealthy = false;
let lastHealthyAt = 0;
const startedAt = Date.now();

// Did server.js shut down deliberately AFTER we last saw it alive? A stale
// marker from a previous day must not suppress a real crash, which is why this
// compares against lastHealthyAt rather than merely testing existence.
function stoppedOnPurpose() {
  try {
    const raw = JSON.parse(fs.readFileSync(STOP_FILE, 'utf8'));
    const at = Number(raw && raw.at);
    return Number.isFinite(at) && at >= lastHealthyAt;
  } catch (e) {
    return false; // unreadable/absent marker reads as "crashed" — fail toward guarding
  }
}

function istStamp() {
  const IST_OFF = 330 * 60 * 1000;
  const ist = new Date(Date.now() + IST_OFF);
  return ist.toISOString().replace('T', ' ').slice(0, 19) + ' IST';
}

function logLine(msg) {
  const line = `[${istStamp()}] ${msg}`;
  // Console output is the last-resort channel if even file logging fails —
  // this watchdog must never throw its way into silence, which is the exact
  // failure mode it exists to catch for the thing it's watching.
  try { console.log(line); } catch (e) { /* nothing more we can do */ }
  try {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
    const IST_OFF = 330 * 60 * 1000;
    const ist = new Date(Date.now() + IST_OFF);
    const fname = 'watchdog-' + ist.toISOString().slice(0, 10) + '.log';
    fs.appendFileSync(path.join(LOG_DIR, fname), line + '\n');
  } catch (e) { /* disk full / locked — still logged to console above */ }
}

// Windows-visible alert with no new dependency: msg.exe ships with every
// Windows install and pops a modal dialog to the interactive session, which
// is what a 15-hour-silent overnight crash actually needs — a console log
// line nobody is looking at is exactly the failure mode being fixed.
// Telegram is deliberately NOT used here — Anoop explicitly disabled it
// (see CLAUDE.md/TODOS.md, 2026-08-11 decision) and this task says not to
// re-enable it even for this.
function alertWindows(message) {
  try {
    const child = spawn('msg.exe', ['*', '/TIME:0', message], {
      windowsHide: false,
      stdio: 'ignore',
    });
    child.on('error', (e) => {
      // msg.exe can be missing/blocked on Home editions or by group policy —
      // fail soft, the file log above already has the record.
      logLine(`[alert] msg.exe unavailable (${e.message}) — alert only in log file`);
    });
  } catch (e) {
    logLine(`[alert] failed to spawn msg.exe: ${e.message}`);
  }
}

function checkHealth() {
  return new Promise((resolve) => {
    let settled = false;
    const req = http.get({ host: 'localhost', port: PORT, path: '/', timeout: HEALTH_TIMEOUT_MS }, (res) => {
      // Any response at all (even a 404/500 from the app) proves the process
      // is alive and the port is bound — that's the fact this checks, not
      // whether a particular route returns 200.
      res.resume();
      if (!settled) { settled = true; resolve(true); }
    });
    req.on('error', () => { if (!settled) { settled = true; resolve(false); } });
    req.on('timeout', () => {
      if (!settled) { settled = true; resolve(false); }
      try { req.destroy(); } catch (e) { /* ignore */ }
    });
  });
}

// ── DID THE SESSION WE ARE WATCHING HAVE LIVE ORDERS ARMED? (2026-09-23) ────
// server.js writes this file at boot. It matters because TV_ALLOW_LIVE_ORDERS
// decides four separate things — whether an order can be placed, whether the
// app-side stop can close, whether the per-trade stop can close, and whether the
// oversize guard can reduce — and launch.bat does not set it.
//
// So relaunching a crashed armed session through launch.bat brought back a
// server that LOOKED healthy (LIVE badge, green watchers, /health 200) and could
// not place or close anything. Found in the watchdog's own log: two such
// relaunches on 2026-09-22, 19:08:34 and 19:22:06, neither noticed, because the
// only symptom is the trade that never happens.
//
// FAIL-CLOSED: an absent or unreadable file means NOT armed, so the watchdog
// falls back to plain launch.bat. A missing memory must never be the reason live
// orders silently switch themselves on.
function attemptRelaunch() {
  const now = Date.now();
  if (now - lastRelaunchAt < RELAUNCH_COOLDOWN_MS) {
    logLine(`[relaunch] skipped — last relaunch attempt was ${Math.round((now - lastRelaunchAt) / 1000)}s ago, cooldown is ${RELAUNCH_COOLDOWN_MS / 1000}s`);
    return;
  }
  lastRelaunchAt = now;
  // Preserve the arming decision the crashed session was running under. This
  // does NOT let the watchdog turn live orders on by itself: it can only restore
  // a state a human already chose.
  const plan = sessionArming.relaunchPlan(LOG_DIR);
  const batName = plan.launcher;
  const launchBat = path.join(APP_DIR, batName);
  if (!fs.existsSync(launchBat)) {
    logLine(`[relaunch] ${batName} not found at ${launchBat} — cannot attempt relaunch`);
    return;
  }
  // Says WHICH launcher and WHY. The difference between these two files is the
  // difference between a stopped-out trade and a naked one, so it is never
  // inferred from silence.
  logLine(`[relaunch] server unreachable — attempting one relaunch via ${batName} (${plan.reason})`);
  try {
    // launch.bat itself kills whatever holds :7433 then starts fresh node
    // server.js — it does not touch TradingView, matching this task's
    // instruction not to. detached + unref so the watchdog's own process
    // isn't tied to the launched window and can keep polling immediately.
    const child = spawn('cmd.exe', ['/c', 'start', '""', '/D', APP_DIR, batName], {
      cwd: APP_DIR,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    child.on('error', (e) => logLine(`[relaunch] spawn failed: ${e.message}`));
  } catch (e) {
    logLine(`[relaunch] exception during spawn: ${e.message}`);
  }
}

let consecutiveFailures = 0;
let alertedThisOutage = false;

const HEARTBEAT_FILE = path.join(LOG_DIR, 'watchdog-heartbeat.json');
// One small file, OVERWRITTEN every poll (2026-09-22).
//
// Why this is needed: the log above records only startup and failures, so a
// HEALTHY watchdog writes nothing at all. That made "never started" and
// "quietly doing its job" indistinguishable from outside the process - and
// only one of those means the machine is unprotected. This is the difference,
// and app/watchdog-status.js reads it.
function writeHeartbeat(healthy) {
  try {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.writeFileSync(HEARTBEAT_FILE, JSON.stringify({
      at: Date.now(), ist: istStamp(), pid: process.pid,
      healthy: !!healthy, consecutiveFailures: consecutiveFailures, pollMs: POLL_MS,
    }));
  } catch (e) { /* a heartbeat that could throw would defeat its own purpose */ }
}
async function pollOnce() {
  let healthy = false;
  try {
    healthy = await checkHealth();
  } catch (e) {
    // checkHealth() already resolves rather than rejects on any failure, but
    // this is the "more bulletproof than the thing it watches" belt-and-braces
    // catch anyway — nothing in this loop is allowed to throw uncaught.
    logLine(`[watchdog] checkHealth threw unexpectedly: ${e && e.message}`);
    healthy = false;
  }

  if (healthy) {
    if (consecutiveFailures > 0) {
      logLine(`[watchdog] server recovered after ${consecutiveFailures} failed check(s)`);
    }
    consecutiveFailures = 0;
    everHealthy = true;
    lastHealthyAt = Date.now();
    writeHeartbeat(true);
    alertedThisOutage = false;
    return;
  }

  consecutiveFailures += 1;
  writeHeartbeat(false);

  // Never seen it up: this watchdog is not guarding anything. Say so and leave,
  // rather than alerting about — and starting — an app nobody launched.
  if (!everHealthy) {
    if (Date.now() - startedAt > STARTUP_GRACE_MS) {
      logLine(`[watchdog] server never answered within ${STARTUP_GRACE_MS / 1000}s of this watchdog starting — exiting without alerting or relaunching (nothing was running to guard)`);
      process.exit(0);
    }
    logLine(`[watchdog] waiting for the server to come up (${consecutiveFailures} check(s) so far) — no alert until it has been seen healthy once`);
    return;
  }

  logLine(`[watchdog] health check FAILED (consecutive: ${consecutiveFailures}) — http://localhost:${PORT}/ unreachable`);

  if (stoppedOnPurpose()) {
    logLine('[watchdog] server was stopped deliberately (logs/server-stopped.json) — exiting, not relaunching');
    process.exit(0);
  }

  if (!alertedThisOutage) {
    alertedThisOutage = true;
    const msg = `PayoutPartner server is DOWN (port ${PORT} unreachable) as of ${istStamp()}. Attempting one automatic relaunch.`;
    alertWindows(msg);
    attemptRelaunch();
  }
}

// The launcher starts a watchdog every time the app starts, so running twice is
// now an ordinary event rather than a mistake — and two of them would mean two
// modals and two relaunches for one outage.
function anotherWatchdogIsLive() {
  try {
    const hb = JSON.parse(fs.readFileSync(HEARTBEAT_FILE, 'utf8'));
    if (!hb || hb.pid === process.pid) return false;
    if (Date.now() - Number(hb.at) > POLL_MS * 2.5) return false;
    process.kill(hb.pid, 0); // throws if that pid is gone
    return true;
  } catch (e) {
    return false;
  }
}

function main() {
  if (anotherWatchdogIsLive()) {
    logLine('[watchdog] another watchdog is already polling — exiting');
    return;
  }
  logLine(`[watchdog] starting — polling http://localhost:${PORT}/ every ${POLL_MS / 1000}s`);
  // Fire one check immediately (don't wait a full interval to notice a server
  // that was already down when the watchdog itself was started).
  pollOnce().catch((e) => logLine(`[watchdog] unexpected error in initial poll: ${e && e.message}`));
  setInterval(() => {
    pollOnce().catch((e) => logLine(`[watchdog] unexpected error in poll loop: ${e && e.message}`));
  }, POLL_MS);
}

process.on('uncaughtException', (e) => {
  // The watchdog must survive its own bugs too — this is the process meant to
  // outlive server.js's crash guards, so it needs the same discipline one
  // level up, with nothing left above it to catch anything further.
  try { logLine(`[watchdog] uncaughtException (survived): ${e && e.stack || e}`); } catch (_) { /* ignore */ }
});
process.on('unhandledRejection', (e) => {
  try { logLine(`[watchdog] unhandledRejection (survived): ${e && e.stack || e}`); } catch (_) { /* ignore */ }
});

main();
