'use strict';
// ── SURFACE LIVENESS: one answer to "is this protection actually up?" ──────
//
// WHY THIS MODULE EXISTS. On 2026-09-30 the oversize chip was green while three
// guards were blind: the positions table painted zero rows, an empty table reads
// identically to a flat account, and nothing noticed. That was the third
// occurrence of ONE shape (2026-09-02 max-per-row, 2026-09-15 G28 empty-state,
// 2026-09-30 empty-read-as-flat): a surface reported itself ARMED because it was
// CONFIGURED on, while the evidence that armed meant anything had stopped
// arriving.
//
// The fix that held was in server.js's positionReadLiveness(): stop asking "have
// I failed recently?" and ask "have I SUCCEEDED recently?". A failure counter can
// only catch failures that route through the counter — it cannot catch a watch
// that stopped ticking, a bridge that went away, a hung read, or the next cause
// nobody has thought of, all of which leave the counter at 0 forever. A success
// timestamp catches every one of them, including the causes nobody has named.
//
// That inversion was correct and it was trapped inside one function serving one
// guard. This module promotes it, and adds the part that was missing: a surface
// cannot be REGISTERED here without declaring what evidence proves it is working
// and how stale is too stale. declare() throws otherwise. That is the
// load-bearing line of the whole file — the 2026-09-30 loss was not a missing
// check, it was a surface that had never been made to say what would prove it
// alive, so there was nothing to check it against.
//
// ── PURE ───────────────────────────────────────────────────────────────────
// No I/O, no clock, no requires. Every caller passes nowMs. That is what makes
// the staleness rules testable at specific ages instead of by waiting.
//
// ── UNKNOWN IS NOT UP (TRUST-PROTOCOL) ─────────────────────────────────────
// A surface with no reading is 'unknown', never 'up'. A roll-up that cannot see
// a surface says so rather than reporting the surfaces it CAN see as the whole
// truth — the same doctrine as feed-protocol.js's "unknown is never folded into
// pass", for the same reason: a green summary covering two thirds of the
// enforcement surface is worse than no summary.

// A surface that has never produced a successful observation is STALE, not
// merely unstarted. A guard that has never seen the account has never been in a
// position to protect it, and "no data yet" is a true statement nobody can act
// on.
function assess(opts) {
  const o = opts || {};
  const nowMs = Number(o.nowMs);
  if (!Number.isFinite(nowMs)) throw new TypeError('surface-liveness: assess() needs nowMs — this module owns no clock');
  const staleAfterMs = Number(o.staleAfterMs);
  if (!(staleAfterMs > 0)) throw new TypeError('surface-liveness: assess() needs a positive staleAfterMs');

  const lastOkAt = Number(o.lastOkAt) > 0 ? Number(o.lastOkAt) : null;
  const ageMs = lastOkAt ? nowMs - lastOkAt : null;
  const neverOk = !lastOkAt;

  // Consecutive observed failures, when the surface counts them. BLIND outranks
  // STALE because it is the more specific statement: "I tried and could not see"
  // is more actionable than "I have not seen in a while", and the repair differs
  // (a panel remount vs. a watch that stopped ticking).
  const failures = Number(o.consecutiveFailures) > 0 ? Number(o.consecutiveFailures) : 0;
  const failuresAlarmAt = Number(o.failuresAlarmAt) > 0 ? Number(o.failuresAlarmAt) : Infinity;
  const blind = failures >= failuresAlarmAt;

  const stale = !blind && (neverOk || ageMs > staleAfterMs);
  return {
    lastOkAt,
    lastReadAgeMs: ageMs,   // legacy name kept: server.js call sites and feed-protocol.js read it
    ageMs,
    neverOk,
    neverRead: neverOk,     // legacy alias, same reason
    blind,
    stale,
    ok: !blind && !stale,
    consecutiveFailures: failures,
    staleAfterMs,
  };
}

// The shared mode ladder for anything that rides a live read. Kept here so
// 'off' / 'blind' / 'stale' / 'alarm-only' / 'armed' mean the same thing on every
// chip, every protocol line and every tab.
//
// `extra` inserts a surface's own state directly BENEATH the see/cannot-see
// rungs and never above them, because nothing a guard did earlier outranks "it
// cannot see the account right now".
function guardMode(opts) {
  const o = opts || {};
  if (!o.armed) return 'off';
  if (o.live && o.live.blind) return 'blind';
  if (o.live && o.live.stale) return 'stale';
  if (o.extra) return o.extra;
  return o.canAct ? 'armed' : 'alarm-only';
}

// ── THE DECLARATION ────────────────────────────────────────────────────────
// Three questions, all required, because each was unanswered somewhere in the
// 2026-09-30 failure:
//   what     — what this surface is, in Anoop's terms, not the function name.
//   evidence — the observation that PROVES it is working. Not "it is enabled".
//   protects — what goes unprotected while it is down. This is the field that
//              turns a red row into a decision: "positions read stale" means
//              nothing on its own, "the size cap, the per-trade stop and the
//              protection band are all unenforced" changes whether he trades.
// Plus the two numbers: cadenceMs (how often evidence should arrive) and
// staleAfterMs (how late is too late). staleAfterMs must exceed cadenceMs, or
// the surface alarms on its own normal rhythm and trains him to ignore it —
// worse than having no alarm, the same call already made at
// OVERSIZE_BLIND_READS_ALARM.
const REQUIRED = ['id', 'label', 'what', 'evidence', 'protects', 'cadenceMs', 'staleAfterMs'];

function declare(spec) {
  const s = spec || {};
  const missing = REQUIRED.filter((k) => s[k] === undefined || s[k] === null || s[k] === '');
  if (missing.length) {
    throw new Error(
      'surface-liveness: cannot declare "' + (s.id || '(no id)') + '" — missing ' + missing.join(', ') + '. '
      + 'Every live surface must say what it is, what evidence proves it is working, what goes unprotected '
      + 'when it stops, and its timing. A surface that cannot answer those is exactly the 2026-09-30 failure: '
      + 'something reporting itself armed with nothing behind it.'
    );
  }
  if (!(Number(s.cadenceMs) > 0)) throw new Error('surface-liveness: "' + s.id + '" needs a positive cadenceMs');
  if (!(Number(s.staleAfterMs) > Number(s.cadenceMs))) {
    throw new Error(
      'surface-liveness: "' + s.id + '" declares staleAfterMs (' + s.staleAfterMs + ') at or below its own '
      + 'cadence (' + s.cadenceMs + '). It would alarm on its normal rhythm, and an alarm that cries wolf is '
      + 'worse than no alarm.'
    );
  }
  return Object.freeze({
    id: String(s.id),
    label: String(s.label),
    what: String(s.what),
    evidence: String(s.evidence),
    protects: String(s.protects),
    cadenceMs: Number(s.cadenceMs),
    staleAfterMs: Number(s.staleAfterMs),
    failuresAlarmAt: Number(s.failuresAlarmAt) > 0 ? Number(s.failuresAlarmAt) : null,
    // Does being down put MONEY at risk, or only insight? Both are reported;
    // only the first should ever stop a trade.
    critical: s.critical !== false,
  });
}

function buildRegistry(specs) {
  const decls = [];
  const byId = new Map();
  for (const spec of (specs || [])) {
    const d = declare(spec);
    if (byId.has(d.id)) throw new Error('surface-liveness: duplicate surface id "' + d.id + '"');
    byId.set(d.id, d);
    decls.push(d);
  }
  return {
    ids: decls.map((d) => d.id),
    all: Object.freeze(decls.slice()),
    get: (id) => byId.get(id) || null,
    assessAll: (readings, nowMs) => assessAll(decls, readings, nowMs),
  };
}

// ── THE ONE CALL ───────────────────────────────────────────────────────────
// "Which protections are actually up right now?" Readings are keyed by surface
// id: { lastOkAt, consecutiveFailures, armed, detail }. A surface with NO
// reading is 'unknown' — never counted as up, never counted as down, and named
// in the summary so the gap is visible rather than averaged away.
function assessAll(decls, readings, nowMs) {
  const r = readings || {};
  const surfaces = decls.map((d) => {
    const obs = r[d.id];
    if (!obs) {
      return {
        id: d.id, label: d.label, state: 'unknown', critical: d.critical,
        what: d.what, evidence: d.evidence, protects: d.protects,
        why: 'No reading was supplied for this surface, so the app does not know whether it is running. '
          + 'Evidence it should be producing: ' + d.evidence + '.',
        live: null,
      };
    }
    if (obs.armed === false) {
      return {
        id: d.id, label: d.label, state: 'off', critical: d.critical,
        what: d.what, evidence: d.evidence, protects: d.protects,
        why: 'Switched off' + (obs.detail ? ' — ' + obs.detail : '') + '. ' + d.protects + ' is not being covered.',
        live: null,
      };
    }
    const live = assess({
      nowMs,
      lastOkAt: obs.lastOkAt,
      staleAfterMs: d.staleAfterMs,
      consecutiveFailures: obs.consecutiveFailures,
      failuresAlarmAt: d.failuresAlarmAt || Infinity,
    });
    const state = live.blind ? 'blind' : (live.stale ? 'stale' : 'up');
    let why;
    if (state === 'up') {
      why = d.evidence + ' arrived ' + Math.round(live.ageMs / 1000) + 's ago, inside the '
        + Math.round(d.staleAfterMs / 1000) + 's bound.';
    } else if (state === 'blind') {
      why = live.consecutiveFailures + ' consecutive failed observations of ' + d.evidence
        + '. ' + d.protects + ' is unenforced while this lasts.';
    } else if (live.neverOk) {
      why = 'No successful observation of ' + d.evidence + ' this session — it has never once been in a '
        + 'position to cover ' + d.protects + '.';
    } else {
      why = d.evidence + ' last arrived ' + Math.round(live.ageMs / 1000) + 's ago against a '
        + Math.round(d.cadenceMs / 1000) + 's cadence — it has stopped. ' + d.protects + ' is unenforced.';
    }
    return {
      id: d.id, label: d.label, state, critical: d.critical,
      what: d.what, evidence: d.evidence, protects: d.protects, why, live,
    };
  });

  const by = (s) => surfaces.filter((x) => x.state === s);
  const down = surfaces.filter((x) => x.state === 'blind' || x.state === 'stale');
  const unknown = by('unknown');
  const off = by('off');
  return {
    nowMs,
    surfaces,
    up: by('up').map((x) => x.id),
    down: down.map((x) => x.id),
    off: off.map((x) => x.id),
    unknown: unknown.map((x) => x.id),
    // criticalDown is the field a trade decision should read. 'off' is excluded
    // deliberately: switching a guard off is a decision Anoop made, and an app
    // that reports his own decision as a fault is an app he stops listening to.
    criticalDown: down.filter((x) => x.critical).map((x) => x.id),
    // Never true while anything is unknown. "Everything is up" is a claim, and a
    // claim made over a surface the app cannot see is the 2026-09-30 green chip.
    //
    // A surface that is switched OFF also falsifies it, even though being off is
    // not a fault. The two statements are different and both have to survive: "no
    // protection has failed" (criticalDown is empty) and "everything is covered"
    // (allUp). A guard he turned off breaks the second without touching the first,
    // and collapsing them would mean either calling his decision a fault or
    // claiming cover he does not have.
    allUp: down.length === 0 && unknown.length === 0 && off.length === 0,
    headline: headline(surfaces, down, unknown, off),
  };
}

function headline(surfaces, down, unknown, off) {
  if (down.length === 0 && unknown.length === 0 && off.length === 0) {
    return 'All ' + surfaces.length + ' live surfaces are producing fresh evidence.';
  }
  const parts = [];
  if (down.length) parts.push(down.length + ' not running (' + down.map((x) => x.label).join(', ') + ')');
  if (unknown.length) parts.push(unknown.length + ' unverifiable (' + unknown.map((x) => x.label).join(', ') + ')');
  // Named last and worded as a choice, not a fault.
  if (off.length) parts.push(off.length + ' switched off (' + off.map((x) => x.label).join(', ') + ')');
  return parts.join('; ') + '.';
}

module.exports = { assess, guardMode, declare, buildRegistry, assessAll, REQUIRED };
