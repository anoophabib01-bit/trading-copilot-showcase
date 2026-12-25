'use strict';
/* ── session-arming.js — how was the RUNNING session armed? (2026-09-23) ────
 *
 * WHY THIS EXISTS. TV_ALLOW_LIVE_ORDERS decides FOUR separate things:
 *   1. whether an order can be placed at all          (handleTradeConfirm)
 *   2. whether the APP-SIDE stop can close a position (enforcePositionProtection)
 *   3. whether the PER-TRADE stop can close           (enforcePerTradeStop)
 *   4. whether the OVERSIZE GUARD can reduce           (oversize-guard)
 * A server that comes back from a crash WITHOUT it looks perfectly healthy —
 * LIVE badge, green watchers, /health 200 — and can do none of the four.
 *
 * And that is exactly what happened. watchdog.js relaunches a dead server through
 * launch.bat, which does not set the flag. The watchdog's own log shows two such
 * relaunches on 2026-09-22 (19:08:34 and 19:22:06) and neither was noticed,
 * because the only symptom is the one thing that never happens: the trade Anoop
 * was waiting for. Worse than the missed entry — a crash while a position is OPEN
 * comes back with no stop of any kind.
 *
 * THE FIX. The running server records how IT was started; the watchdog reads that
 * before relaunching and picks launch-live.bat when the session it was watching
 * was armed. This does NOT let the watchdog arm anything: it can only restore a
 * state a human already chose by double-clicking the right shortcut. That
 * property is the whole reason the flag is an env var and not a config setting
 * (see START PAYOUTPARTNER (LIVE ORDERS).bat), and it is preserved here.
 *
 * FAIL-CLOSED. An absent, empty, unreadable or malformed file reads as NOT
 * armed, so the watchdog falls back to plain launch.bat. A missing memory must
 * never be the reason live orders silently switch themselves on — the failure
 * direction here has to be "it didn't trade", never "it traded".
 *
 * PURE except for the one read/write pair at the bottom, and both take the
 * directory as an argument so they can be tested without touching app/logs.
 */

const ARMING_FILE = 'session-arming.json';

// The launcher that preserves an armed session. Both files live in app/.
const LAUNCHER_ARMED = 'launch-live.bat';
const LAUNCHER_PLAIN = 'launch.bat';

/**
 * Read the arming record. Never throws; every bad shape returns the safe answer.
 *
 * @param {string} logsDir  directory holding session-arming.json
 * @param {function} [readFile]  injectable for tests
 * @returns {{liveOrdersEnabled:boolean, at:string|null, pid:number|null, found:boolean}}
 */
function readArming(logsDir, readFile) {
  const notArmed = { liveOrdersEnabled: false, at: null, pid: null, found: false };
  try {
    const fs = require('fs');
    const path = require('path');
    const read = readFile || ((p) => fs.readFileSync(p, 'utf8'));
    const raw = JSON.parse(read(path.join(String(logsDir || ''), ARMING_FILE)));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return notArmed;
    return {
      // Strict === true: "yes", 1 and "true" are configuration typos, and a typo
      // must not be the thing that arms the order path.
      liveOrdersEnabled: raw.liveOrdersEnabled === true,
      at: typeof raw.at === 'string' ? raw.at : null,
      pid: Number.isFinite(Number(raw.pid)) ? Number(raw.pid) : null,
      found: true,
    };
  } catch (e) {
    return notArmed;
  }
}

/** Which launcher restores this session? Only ever one of two known files. */
function launcherFor(armed) {
  return armed === true ? LAUNCHER_ARMED : LAUNCHER_PLAIN;
}

/**
 * The launcher decision, with the reason, so the watchdog can say WHY in its log.
 * The difference between these two files is the difference between a stopped-out
 * position and a naked one, so it is never inferred from silence.
 */
function relaunchPlan(logsDir, readFile) {
  const arming = readArming(logsDir, readFile);
  return {
    launcher: launcherFor(arming.liveOrdersEnabled),
    armed: arming.liveOrdersEnabled,
    arming: arming,
    reason: arming.liveOrdersEnabled
      ? 'preserving LIVE ORDERS: an armed session must come back armed'
      : (arming.found ? 'this session was not armed' : 'no arming record — assuming not armed'),
  };
}

/** Write the record. Called by server.js at boot; the only writer. */
function writeArming(logsDir, input) {
  const fs = require('fs');
  const path = require('path');
  const atomicWrite = require('./atomic-write');
  const i = input || {};
  const dir = String(logsDir || '');
  fs.mkdirSync(dir, { recursive: true });
  const record = {
    liveOrdersEnabled: i.liveOrdersEnabled === true,
    at: i.at || new Date().toISOString(),
    pid: Number.isFinite(Number(i.pid)) ? Number(i.pid) : process.pid,
  };
  atomicWrite.writeAtomic(path.join(dir, ARMING_FILE), JSON.stringify(record, null, 2), 'utf8');
  return record;
}

module.exports = {
  ARMING_FILE, LAUNCHER_ARMED, LAUNCHER_PLAIN,
  readArming, launcherFor, relaunchPlan, writeArming,
};
