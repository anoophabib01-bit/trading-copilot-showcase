'use strict';
// ── Autonomy: ONE mode, ASSIST — what it is allowed to do ──────────────────
// Anoop, 2026-10-01: "instead of confusing in 4 modes lets merge all the modes
// into just one as ASSIST."
//
// Same instinct as the 2026-09-02 provider consolidation ("five providers with
// four key fields and non-obvious precedence is creating a lot of confusion"),
// and the same answer: fewer things that can be in a state nobody can name.
//
// ── WHAT THIS REPLACED, AND WHAT THAT MEANS ────────────────────────────────
// The ladder was MYSELF -> SHADOW -> ASSIST -> CONTROL(live), four rungs with
// an evidence bar between the last two. It is now:
//
//   OFF (MYSELF)  <->  ASSIST
//
// OFF is not a rung any more; it is this feature being switched off. So there
// is exactly one answer to "what is the app allowed to do": propose a ticket
// for every setup, and place nothing until Anoop clicks it.
//
// THE TWO RUNGS THAT WENT, AND WHY REMOVING THEM IS SAFE:
//
//   CONTROL / 'live' — unattended order placement. GONE, and gone from
//     EXECUTING_MODES by construction, so no rules.json edit can bring it
//     back. This is a strict reduction in what the app may do: before today,
//     rules.json carried an ACTIVE evidence-bar waiver granting CONTROL to
//     C-ADX (granted 2026-09-23 against 3 resolved trades on a bar of 40), so
//     unattended execution was genuinely reachable. It no longer is, by
//     anyone, for any playbook. With no consumer left, the whole evidence bar
//     (LIVE_REQUIREMENTS) and the waiver machinery go with it.
//
//   SHADOW — record-only. Gone as a MODE. Shadow RECORDING is untouched: it
//     was never driven by this mode in the first place. What records versus
//     what may trade is `shadowOnly` PER PLAYBOOK in playbook-registry.js
//     (A, B, C are all shadowOnly:true today), and the measurement chain that
//     consumes it — signal-ledger -> signal-outcome -> drift-edge — contains
//     zero references to autonomy. The machine-order recorder reads only
//     sizesFor() and riskCapUsd() from the active mode, so in an ASSIST-only
//     world it records at ASSIST's sizes and ASSIST's cap. The evidence keeps
//     building; it just stops having a mode of its own.
//
// ── MIGRATION RESOLVES TOWARD SAFETY, PER VALUE ────────────────────────────
// DATA/autonomy/state.json may still hold 'shadow' or 'live' from before
// today. Reading an unknown mode as 'off' is this repo's usual fail-closed
// move, but it is WRONG for one of these two and the difference matters:
//
//   'live'   -> 'assist'   TIGHTER. It could place orders unattended; now the
//                          same setups need a click. Honouring the intent (the
//                          app may act) at the safer of the two settings.
//   'shadow' -> 'off'      SHADOW PLACED NOTHING. Mapping it to ASSIST would
//                          silently grant order placement to a state that
//                          never had it — the one migration that could cost
//                          money. OFF places nothing, which is what shadow did.
//   anything else -> 'off'
//
// Every call site gets this for free because normaliseMode() applies it, so
// there is no path that reads a legacy value raw. Pinned by
// test/autonomy-modes.test.js.
//
// ── THE SAFETY PROPERTY THIS MODULE STILL GUARANTEES ───────────────────────
// A per-mode config may only ever be TIGHTER than the global rules, never
// looser. riskCapUsd() returns the MINIMUM of the mode's cap and the global
// perTradeMaxLoss, so a typo in the autonomyModes block cannot widen the
// account's risk — the worst a bad edit can do is refuse trades.
//
// PURE. Reads config, returns decisions. Places nothing, writes nothing.

// The only two states. 'off' is the feature switched off, not a rung.
const MODES = ['off', 'assist'];

// Modes that can put an order in front of the broker at all. ASSIST is the
// only one, and it cannot do so without a human click — handleTradeConfirm
// remains the sole code path that places an order. 'live' is absent BY
// CONSTRUCTION, not by configuration: no rules.json edit can add it.
const EXECUTING_MODES = new Set(['assist']);

// Legacy persisted mode ids -> the state they map to now. See the migration
// note in the header for why these two map differently.
const LEGACY_MODES = { live: 'assist', shadow: 'off', control: 'assist' };

// mode id -> the key it is configured under in rules.json.autonomyModes
const CONFIG_KEY = { assist: 'assist' };

// Human-facing names, so a badge and a log line never drift apart.
const LABELS = { off: 'MYSELF', assist: 'ASSIST' };

// Defaults are the SAFE end of every axis: disabled, no execution. A missing
// or malformed autonomyModes block must behave exactly like the feature is
// switched off, which is the same failure direction autonomy-store takes on a
// corrupt state file.
//
// perTradeRiskCapUsd 300 is kept in step with rules.json. This block is the
// fallback for a MISSING or malformed config, so a default that disagreed with
// the deployed number would make a broken config behave more permissively OR
// more strictly than the real one — and this branch exists precisely for the
// case where nobody can tell which is in force.
const MODE_DEFAULTS = {
  assist: {
    enabled: false,
    silent: false,
    sizes: [2],
    perTradeRiskCapUsd: 300,
    dailyLossCeilingUsd: 200,
    autoResetDaily: false,
    playbooks: null,
  },
};

/**
 * Map a legacy persisted mode id onto a current one. Separate from
 * normaliseMode so the migration is testable on its own and so the mapping
 * lives in exactly one place.
 */
function migrateMode(mode) {
  const m = String(mode == null ? '' : mode).trim().toLowerCase();
  if (MODES.includes(m)) return m;
  return LEGACY_MODES[m] || 'off';
}

function normaliseMode(mode) {
  return migrateMode(mode);
}

function label(mode) { return LABELS[normaliseMode(mode)] || 'MYSELF'; }

function canExecute(mode) { return EXECUTING_MODES.has(normaliseMode(mode)); }

function positiveInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && Math.floor(n) === n ? n : null;
}

function positiveNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// A strict numeric read, for values where "absent" must NOT become zero.
//
// Number(null), Number(''), Number([]) and Number(false) are all 0, and 0 is
// finite — so a plain Number.isFinite(Number(v)) check reads a MISSING risk
// figure as a $0 risk and waves it through every cap. Caught by
// test/autonomy-modes.test.js on the first run of this module; on the live path
// it would have meant an order whose risk failed to compute being treated as
// the safest possible order rather than the most suspect one.
function strictNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Resolved config for one mode. Never throws and never returns undefined —
 * a caller on the live path must be able to use the result without guarding.
 */
function modeConfig(rules, mode) {
  const m = normaliseMode(mode);
  if (m === 'off') {
    return { mode: 'off', label: 'MYSELF', enabled: true, silent: false, canExecute: false, sizes: [] };
  }
  const defaults = MODE_DEFAULTS[m] || {};
  let raw = {};
  try {
    const block = (rules && rules.autonomyModes) || {};
    raw = block[CONFIG_KEY[m]] || {};
  } catch (e) { raw = {}; }

  const sizes = (Array.isArray(raw.sizes) ? raw.sizes : defaults.sizes || [])
    .map(positiveInt).filter((n) => n != null);

  return Object.assign({}, defaults, {
    mode: m,
    label: LABELS[m],
    // Strict === true, not truthiness: a mode is enabled only when the config
    // says so in as many words. "yes", 1 and "true" are configuration typos,
    // and a typo must not arm an executing mode.
    enabled: raw.enabled === true,
    silent: raw.silent != null ? raw.silent === true : defaults.silent === true,
    canExecute: EXECUTING_MODES.has(m),
    // An empty/invalid sizes list falls back to the defaults rather than to
    // "no size", which would silently record nothing at all — the exact
    // failure the [4,6] misconfiguration produced for shadow's whole life.
    sizes: sizes.length ? sizes : (defaults.sizes || []),
    perTradeRiskCapUsd: positiveNum(raw.perTradeRiskCapUsd) != null
      ? positiveNum(raw.perTradeRiskCapUsd) : (defaults.perTradeRiskCapUsd || null),
    dailyLossCeilingUsd: positiveNum(raw.dailyLossCeilingUsd) != null
      ? positiveNum(raw.dailyLossCeilingUsd) : (defaults.dailyLossCeilingUsd || null),
    autoResetDaily: raw.autoResetDaily === true,
    playbooks: Array.isArray(raw.playbooks) && raw.playbooks.length
      ? raw.playbooks.map(String) : (defaults.playbooks || null),
  });
}

// Is this mode both permitted by the master switch AND switched on itself?
// Both are required: autonomyEnabled is the hard kill switch (rules.json), the
// per-mode flag is what lets the feature be configured off without removing it.
function isModeEnabled(rules, mode) {
  const m = normaliseMode(mode);
  if (m === 'off') return true;
  try { if ((rules || {}).autonomyEnabled !== true) return false; } catch (e) { return false; }
  return modeConfig(rules, m).enabled;
}

// The contract sizes this mode records/trades at.
function sizesFor(rules, mode) { return modeConfig(rules, mode).sizes; }

// Should this mode stay quiet — no tickets in chat, no badge churn, no push?
// ASSIST is never silent: its entire mechanism is showing Anoop a ticket. The
// function stays because callers read it, and because `silent` is still a
// configurable field; it simply has no mode that defaults to true any more.
// (SHADOW defaulted to true — it ran WHILE Anoop traded his own account, and on
// 2026-08-26 its tickets in the chat made a live session confusing enough that
// he switched the whole feature off.)
function isSilent(rules, mode) { return modeConfig(rules, mode).silent === true; }

/**
 * The per-trade risk ceiling in force for a mode, in dollars.
 *
 * ALWAYS the tighter of {mode cap, global perTradeMaxLoss}. See the header:
 * a mode config may narrow the account's risk, never widen it.
 */
function riskCapUsd(rules, mode) {
  const global = positiveNum((rules || {}).perTradeMaxLoss);
  const modeCap = positiveNum(modeConfig(rules, mode).perTradeRiskCapUsd);
  if (global == null) return modeCap;      // no global configured
  if (modeCap == null) return global;      // mode inherits the global
  return Math.min(global, modeCap);
}

/**
 * May this mode take an order risking `riskUsd`?
 *
 * Returns a REASON on refusal rather than a bare false, because these refusals
 * are recorded and read back: "how often did a detector propose a setup the
 * mode is forbidden to take" is a finding about the detector, and it is
 * unanswerable if every refusal collapses to the same word.
 */
function checkOrderRisk(rules, mode, riskUsd) {
  const cap = riskCapUsd(rules, mode);
  const r = strictNumber(riskUsd);
  if (r == null) {
    // Unknown risk is never "small enough". Same discipline as oversize-guard
    // treating an unreadable size as unknown rather than as zero.
    return { allowed: false, reason: 'risk is not computable — refusing rather than assuming it is small' };
  }
  if (cap != null && r > cap) {
    return {
      allowed: false,
      cap,
      reason: `$${r.toFixed(0)} risk exceeds the $${cap} per-trade limit for ${label(mode)}`,
    };
  }
  return { allowed: true, cap };
}

// May this mode trade this playbook? A null playbook list means "no per-mode
// restriction configured" and defers to whatever gates the caller already
// applies — it does NOT mean "all playbooks", which would let a dropped config
// key quietly widen the grant.
function isPlaybookAllowed(rules, mode, playbook) {
  const cfg = modeConfig(rules, mode);
  if (!Array.isArray(cfg.playbooks)) return true;
  const p = String(playbook || '');
  // A 'C' arriving here is an ENGULF SETUP, never the validity gate —
  // playbook-spec.js marks the real C as isGate:true and planEntry() refuses
  // it outright. Until 2026-09-01 that engulf was LTF-ENGULF; now every
  // always-on engulf watcher is Playbook A, so 'C' and the retired
  // 'LTF-ENGULF' both resolve there. Same aliasing armSetup does.
  const alias = (p === 'C' || p === 'LTF-ENGULF') ? 'A' : p;
  return cfg.playbooks.includes(p) || cfg.playbooks.includes(alias);
}

module.exports = {
  MODES, EXECUTING_MODES, CONFIG_KEY, LABELS, MODE_DEFAULTS, LEGACY_MODES,
  normaliseMode, migrateMode, label, canExecute,
  modeConfig, isModeEnabled, sizesFor, isSilent,
  riskCapUsd, checkOrderRisk, isPlaybookAllowed,
};
