'use strict';
// ── Autonomy store — all CONTROL-toggle data, one folder PER MODE ──────────
// Anoop, 2026-08-26: "create a new folder and work under it to save all the
// data you need after turning on the toggle so that there is no confusion."
// Anoop, 2026-08-29: "each mode should have separate folder to avoid confusion
// and if currently not made make new folder and store everything accordingly."
//
// That folder is DATA/autonomy/ and this module is the ONLY thing that writes
// to it. See its README.md for the file-by-file map.
//
// ── THE LAYOUT ─────────────────────────────────────────────────────────────
//   DATA/autonomy/
//     state.json            which mode is active, who armed it, when
//     decisions.jsonl       every mode request, granted or refused
//     shadow/               orders.jsonl outcomes.jsonl daily/
//     assist/               orders.jsonl outcomes.jsonl daily/ approvals.jsonl
//     control/              orders.jsonl outcomes.jsonl daily/ interventions.jsonl
//     human/                trades.jsonl
//
// ── WHY ONE FOLDER PER MODE, AND NOT ONE FILE WITH A `mode` COLUMN ─────────
// Because the folders are what make a promotion decision honest.
//
// Each mode produces a track record, and the next rung up is granted on it.
// But a record only describes the system that produced it: SHADOW's profit
// factor at 2 contracts with SIMULATED fills says nothing about CONTROL at 2
// contracts with REAL slippage, a different exit rule and a tighter risk cap.
// If all three streams share a file, computing "the track record" means
// remembering to filter — and the day someone forgets, a good shadow number
// promotes a system that has never existed. Separate folders make that
// mistake impossible to make by accident rather than merely discouraged.
//
// The rule this layout enforces: evidence transfers between modes only when
// the (playbook, size, exitPolicy) tuple is identical. See
// AUTONOMY_MODES_SPEC.md §4.
//
// ── WHY `human/` IS NOT A MODE FOLDER ──────────────────────────────────────
// Anoop's own trades are his trades no matter which mode happens to be
// running. Filing them under the active mode would mean the same behaviour
// lands in three different folders depending on a toggle he flipped for
// unrelated reasons, and the one comparison worth making — his discretion
// versus the machine on the same market — would need a union of all of them.
// One stream, always.
//
// FAILURE-TOLERANT, in the same shape as ledgerSignal(): a disk problem must
// never break the live path. Every write is wrapped; a failure logs and
// returns false rather than throwing into a trading loop.

const fs = require('fs');
const path = require('path');
const atomicWrite = require('./atomic-write');

// Mode ids that own a folder.
//
// 2026-10-01: the modes collapsed to OFF <-> ASSIST, so 'assist' is the only
// folder anything writes to now. The legacy ids stay MAPPED rather than
// deleted for two separate reasons:
//   - DATA/autonomy/shadow/ and DATA/autonomy/control/ hold real recorded
//     history (orders.jsonl, outcomes.jsonl, daily/). A reader asked for
//     'shadow' must still find it; the promotion decisions that folder
//     separation existed to keep honest were made against those files.
//   - a legacy mode string reaching this module must land somewhere
//     predictable rather than in a new folder named after a mode that no
//     longer exists.
// Kept as a local map so this module has no require-time dependency on
// autonomy-modes.js.
const MODE_FOLDER = { assist: 'assist', shadow: 'shadow', live: 'control', control: 'control' };
const HUMAN_FOLDER = 'human';

function autonomyDir(dataDir) {
  return path.join(dataDir, 'autonomy');
}

function ensureDir(dataDir) {
  const dir = autonomyDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Folder for one mode. Anything unknown falls back to the ACTIVE mode's folder
// rather than throwing: the alternative is a live recording path that can crash
// on an unexpected mode string, and losing one row to a mislabelled folder is
// far cheaper than losing the write.
//
// 2026-10-01: that fallback was 'shadow', which was right while SHADOW was the
// record-only rung — a row of unknown provenance belonged with the rows that
// had never been placed. With SHADOW gone as a mode, 'shadow' would now be a
// folder nothing else writes to and nothing routinely reads, i.e. a silent
// drop. 'assist' is where the live record lives, so that is where an
// unlabelled row has to go to still be seen.
function modeFolder(mode) {
  return MODE_FOLDER[String(mode || '').toLowerCase()] || 'assist';
}

function modeDir(dataDir, mode) {
  return path.join(autonomyDir(dataDir), modeFolder(mode));
}

function ensureModeDir(dataDir, mode) {
  const dir = modeDir(dataDir, mode);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ── state.json — the toggle's memory across restarts ──────────────────────
// Kept HERE rather than in ~/.trading-copilot-config.json (where mode/tradingMode
// live) so the whole autonomy record travels together and can be inspected,
// archived or deleted as one unit. Never defaults to anything but 'off': a
// control switch that comes back on by itself after a crash is the last thing
// an account with six blow-ups behind it needs.
//
// Deliberately at the ROOT, not per mode: there is exactly one answer to "who
// is trading right now", and a per-mode copy could disagree with itself.
const DEFAULT_STATE = { mode: 'off', armedBy: null, armedAt: null, shadowDays: 0, lastShadowDay: null };

function readState(dataDir) {
  try {
    const f = path.join(autonomyDir(dataDir), 'state.json');
    if (!fs.existsSync(f)) return Object.assign({}, DEFAULT_STATE);
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    return Object.assign({}, DEFAULT_STATE, s || {});
  } catch (e) {
    // A corrupt state file must read as OFF, never as whatever it last was.
    console.warn('[autonomy-store] state unreadable, defaulting to OFF:', e.message);
    return Object.assign({}, DEFAULT_STATE);
  }
}

function writeState(dataDir, state) {
  try {
    const dir = ensureDir(dataDir);
    const merged = Object.assign({}, DEFAULT_STATE, state || {});
    atomicWrite.writeAtomic(path.join(dir, 'state.json'), JSON.stringify(merged, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('[autonomy-store] state write failed:', e.message);
    return false;
  }
}

// Count a day of SHADOW operation exactly once, keyed on the trading day
// stamp. Called on any day the gate ran in shadow; repeat calls the same day
// are no-ops. This is what LIVE's `minShadowDays` requirement counts, so it
// must never be inflatable by restarting the app.
function markShadowDay(dataDir, dayStamp) {
  const st = readState(dataDir);
  if (!dayStamp || st.lastShadowDay === dayStamp) return st;
  st.shadowDays = (Number(st.shadowDays) || 0) + 1;
  st.lastShadowDay = dayStamp;
  writeState(dataDir, st);
  return st;
}

// ── append-only records ───────────────────────────────────────────────────
function appendJsonl(dir, file, row) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, file), JSON.stringify(row) + '\n', 'utf8');
    return true;
  } catch (e) {
    console.error(`[autonomy-store] ${file} write failed:`, e.message);
    return false;
  }
}

function readJsonlAt(dir, file) {
  try {
    const f = path.join(dir, file);
    if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, 'utf8').split('\n')
      .filter((l) => l.trim())
      .map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
}

// Read a file from one mode's folder.
function readJsonl(dataDir, mode, file) {
  return readJsonlAt(modeDir(dataDir, mode), file);
}

// Read a file from the autonomy ROOT (state/decisions live there).
function readRootJsonl(dataDir, file) {
  return readJsonlAt(autonomyDir(dataDir), file);
}

// Every time the gate was asked to act — including, and especially, refusals.
// A gate that only records what it did would hide the far more interesting
// record of what it declined and why. Root-level: a mode request is ABOUT the
// modes, it does not belong to any one of them.
function recordDecision(dataDir, decision) {
  return appendJsonl(ensureDir(dataDir), 'decisions.jsonl', Object.assign({
    ts: new Date().toISOString(),
  }, decision || {}));
}

// An order a MODE would have placed (shadow) or did place (assist/control).
// `submitted` is explicit rather than implied by the folder, so a reader never
// has to know which directory they are in to know whether real money moved.
function recordOrder(dataDir, mode, order) {
  return appendJsonl(ensureModeDir(dataDir, mode), 'orders.jsonl', Object.assign({
    ts: new Date().toISOString(),
    submitted: false,
    mode: String(mode || 'shadow').toLowerCase(),
  }, order || {}));
}

// Resolution of a machine order, written to its OWN file.
//
// orders.jsonl is append-only and must stay the untouched record of what was
// PROPOSED, at the time it was proposed — the same separation
// signal-outcome.js keeps between the signal ledger and its outcomes. Editing
// a proposal in place to add its result would destroy the one property that
// makes the record trustworthy: that it was written before the outcome was
// knowable.
function recordOutcome(dataDir, mode, outcome) {
  return appendJsonl(ensureModeDir(dataDir, mode), 'outcomes.jsonl', Object.assign({
    ts: new Date().toISOString(),
  }, outcome || {}));
}

// A trade ANOOP took. One stream regardless of mode — see the header.
function recordHumanTrade(dataDir, trade) {
  return appendJsonl(path.join(autonomyDir(dataDir), HUMAN_FOLDER), 'trades.jsonl', Object.assign({
    ts: new Date().toISOString(),
    kind: 'human-trade',
  }, trade || {}));
}

function readHumanTrades(dataDir) {
  return readJsonlAt(path.join(autonomyDir(dataDir), HUMAN_FOLDER), 'trades.jsonl');
}

// ── ORDERS THE APP ITSELF SUBMITTED (2026-09-22) ──────────────────────────
// The fold watches the BROKER and cannot tell an order this app placed from one
// Anoop clicked, so a trade placed by handleTradeConfirm landed in the HUMAN
// stream. This is the missing half: what the app actually sent. Root-level, like
// decisions.jsonl, because 'the app acted' is not a property of any one mode.
//
// Deliberately tiny — side, qty, symbol, when, what it came from. A lookup table
// for order-origin.js, not a trade record; the trade record is the day record.
function recordPlacedOrder(dataDir, order) {
  return appendJsonl(ensureDir(dataDir), 'placed-orders.jsonl', Object.assign({
    ts: Date.now(),
    kind: 'app-placed-order',
  }, order || {}));
}

function readPlacedOrders(dataDir) {
  return readJsonlAt(autonomyDir(dataDir), 'placed-orders.jsonl');
}

// A ticket ASSIST showed and Anoop approved or refused. Its own file because
// the REFUSALS are the point: "the machine wanted this, he said no, here is
// what price did next" is a signal neither SHADOW (never shows him the ticket)
// nor CONTROL (never asks) can produce.
function recordApproval(dataDir, approval) {
  return appendJsonl(ensureModeDir(dataDir, 'assist'), 'approvals.jsonl', Object.assign({
    ts: new Date().toISOString(),
  }, approval || {}));
}

// Something CONTROL did to the account without being asked — a reduction, a
// flatten, a breaker trip. Separate from orders.jsonl because an intervention
// is not a trade and must never be counted as one in a track record.
function recordIntervention(dataDir, intervention) {
  return appendJsonl(ensureModeDir(dataDir, 'live'), 'interventions.jsonl', Object.assign({
    ts: new Date().toISOString(),
  }, intervention || {}));
}

// Rows written before the human/machine split carry no `kind`. They were all
// machine orders, so they are treated as such rather than silently dropped —
// discarding history to simplify a filter is how a track record quietly
// shrinks.
function isMachineOrder(o) {
  return o.kind === 'machine-order' || o.kind == null;
}

// An order the risk rules would have refused. Recorded so the refusal rate is
// visible, but NEVER counted toward the track record a mode is promoted on — a
// profit factor built partly from trades the mode is forbidden to place is a
// number about a system that does not exist.
function isBlocked(o) {
  return !!(o && o.blocked);
}

// Machine orders in this mode that still have no resolution. What the resolver
// works on.
function pendingMachineOrders(dataDir, mode) {
  const done = new Set(readJsonl(dataDir, mode, 'outcomes.jsonl').map((o) => o && o.id).filter(Boolean));
  return readJsonl(dataDir, mode, 'orders.jsonl')
    .filter((o) => o && isMachineOrder(o) && !isBlocked(o) && o.id && !done.has(o.id));
}

// Orders joined to their resolutions, within ONE mode. One row per RESOLVED
// order.
//
// `opts.maxRiskUsd` filters to orders the reading mode would actually have been
// allowed to place — the same class of error as counting `blocked` rows toward
// the profit factor. See AUTONOMY_MODES_SPEC.md §8.1.
//
// 2026-09-23: the caps it was written for have since converged (shadow, assist
// and control all resolve to $300), so the filter no longer separates the
// folders. It is KEPT because it is the thing that makes a future divergence
// fail closed instead of silently widening a promotion.
// ONE IMPLEMENTATION (2026-09-23). This used to be its own loop and counted
// DUPLICATE order rows as separate trades: shadow/orders.jsonl carries the
// 2026-09-21 C-ADX setup at 30234.00 TWICE (same id, same setupId, same risk),
// with its outcome row duplicated to match — so the C-ADX record read 4 resolved
// trades and PF 12.7 when the truth was 3 and 8.26. Found while pointing
// autonomyEvidence at every folder, which is what made the two readers disagree
// in the first place. Delegating means the single-mode and cross-mode readers
// cannot drift apart again.
function resolvedMachineOrders(dataDir, mode, playbook, contracts, opts) {
  return resolvedMachineOrdersAcrossModes(dataDir, [mode], playbook, contracts, opts);
}

// ── THE COMPLETE RECORD — every folder, one row per order (2026-09-23) ─────
// Anoop: "letting the app do execute trades is control mode and everything
// should be saved in it."
//
// The per-mode folders were built on 2026-08-29 so that an order could say which
// mode proposed it, and that part is right and is kept — every row still records
// its own mode. What was wrong was what the GATE READ: autonomyEvidence() read
// the 'shadow' folder alone, so the moment Anoop switched to ASSIST the track
// record that promotes CONTROL stopped growing. On 2026-09-23 the folders held
// shadow 8 orders / assist 1 / control none, and the gate was reading the 8.
//
// The original reason for the single-folder read was a cap mismatch — shadow
// recorded under the global $300 while CONTROL ran at $200, so reading shadow for
// a promotion would have granted it on trades CONTROL was forbidden to take. That
// reason is GONE: all three modes now resolve to the same $300 cap, and the
// maxRiskUsd filter below still excludes any row above whatever cap is asked for,
// so a future divergence cannot silently widen a promotion either.
//
// Dedupe is by the row's own id (falling back to setupId|contracts|day), because
// a row that somehow exists in two folders must count once. Counting it twice
// would inflate a track record toward the 40-trade bar — the same failure the
// legacy-layout migration refuses to risk.
const RECORDING_FOLDERS = Object.freeze(['shadow', 'assist', 'control']);

function resolvedMachineOrdersAcrossModes(dataDir, modes, playbook, contracts, opts) {
  const list = Array.isArray(modes) && modes.length ? modes : RECORDING_FOLDERS;
  const maxRiskUsd = Number((opts || {}).maxRiskUsd);
  // Outcomes are pooled across the same folders: a row's resolution lives beside
  // it, and the join key is the row id, which is unique per order.
  const byId = new Map();
  for (const m of list) {
    for (const o of readJsonl(dataDir, m, 'outcomes.jsonl')) if (o && o.id) byId.set(o.id, o);
  }
  const seen = new Set();
  const out = [];
  for (const m of list) {
    for (const o of readJsonl(dataDir, m, 'orders.jsonl')) {
      if (!o || !isMachineOrder(o) || isBlocked(o)) continue;
      if (playbook && o.playbook !== playbook) continue;
      if (contracts != null && o.contracts !== contracts) continue;
      // Unknown risk is excluded when a cap applies, never assumed to fit.
      if (Number.isFinite(maxRiskUsd)
        && !(typeof o.riskUsd === 'number' && Number.isFinite(o.riskUsd) && o.riskUsd <= maxRiskUsd)) continue;
      // ONLY COLLAPSE WHAT IS PROVABLY THE SAME ORDER. An id, or a setupId, is
      // evidence that two rows describe one setup; the ABSENCE of both is not
      // evidence of anything, and a key built from empty strings would silently
      // merge every anonymous row in the file into one trade. Caught by
      // autonomy-store.test.js on the first run of this function — its four-row
      // equity fixture carries no ids, and the first version collapsed it to 1.
      const key = (o.id != null && String(o.id) !== '')
        ? 'id:' + String(o.id)
        : ((o.setupId != null && String(o.setupId) !== '')
          ? 'k:' + String(o.setupId) + '|' + String(o.contracts) + '|' + String(o.day)
          : null);
      if (key != null) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      let row = o;
      if (!(o.resolved && Number.isFinite(o.netUsd))) {
        const r = byId.get(o.id);
        if (!r) continue;
        row = Object.assign({}, o, { resolved: true, netUsd: r.netUsd, outcome: r.outcome, bars: r.bars });
      }
      // fromMode is added so a reader can still tell WHERE a row came from
      // without the folder being the only place that knowledge lives.
      out.push(Object.assign({}, row, { fromMode: m }));
    }
  }
  return out;
}

// ── daily rollup — what the gate reads to decide about promotion ──────────
// Only orders that actually RESOLVED count. A pending order is not a scratch
// and must not dilute the profit factor toward 1.0, which is the same refusal
// signal-outcome.js makes on a partial horizon.
function rollupDay(dataDir, mode, dayStamp) {
  // Joined view: resolution lives in outcomes.jsonl, so reading `o.resolved`
  // off the order row alone would report every day as empty.
  const orders = resolvedMachineOrders(dataDir, mode).filter((o) => o && o.day === dayStamp);

  // ── PER SIZE, NEVER SUMMED ACROSS SIZES ──────────────────────────────────
  // The same signal is recorded once per configured size, so adding them
  // produces a number that describes no account that could exist. A first run
  // of this showed 10 real setups reported as +$9,095 — the 4c result ($3,638)
  // plus the 6c result ($5,457) — which reads as a day's P&L and is nothing of
  // the kind. Each size is its own hypothetical account and is totalled alone.
  const bySize = new Map();
  for (const o of orders) {
    const key = o.contracts != null ? o.contracts : 'unknown';
    if (!bySize.has(key)) bySize.set(key, { contracts: key, wins: 0, losses: 0, grossWin: 0, grossLoss: 0 });
    const b = bySize.get(key);
    const net = Number(o.netUsd);
    if (!Number.isFinite(net)) continue;
    if (net > 0) { b.wins++; b.grossWin += net; } else { b.losses++; b.grossLoss += Math.abs(net); }
  }

  const sizes = Array.from(bySize.values()).map((b) => ({
    contracts: b.contracts,
    resolved: b.wins + b.losses,
    wins: b.wins, losses: b.losses,
    netUsd: Math.round((b.grossWin - b.grossLoss) * 100) / 100,
    profitFactor: b.grossLoss > 0 ? Math.round((b.grossWin / b.grossLoss) * 100) / 100 : null,
  })).sort((a, b) => (a.contracts || 0) - (b.contracts || 0));

  const allProposed = readJsonl(dataDir, mode, 'orders.jsonl')
    .filter((o) => o && isMachineOrder(o) && o.day === dayStamp);
  const proposed = allProposed.filter((o) => !isBlocked(o));
  const blocked = allProposed.filter(isBlocked);
  // Distinct SETUPS, not rows — the honest count of how many times a playbook
  // actually fired, independent of how many sizes each fire was recorded at.
  const distinctSetups = new Set(proposed.map((o) => o.setupId || o.id)).size;

  const summary = {
    day: dayStamp,
    mode: String(mode || 'shadow').toLowerCase(),
    setupsFired: distinctSetups,
    ordersRecorded: proposed.length,
    // Surfaced, not buried: how often a detector proposed a setup the risk
    // rules forbid is a finding about the detector.
    blockedByRisk: blocked.length,
    // Per-size results. There is deliberately no top-level netUsd: any single
    // number here would have to pick a size or add them, and both mislead.
    sizes,
  };
  try {
    const dir = path.join(ensureModeDir(dataDir, mode), 'daily');
    fs.mkdirSync(dir, { recursive: true });
    atomicWrite.writeAtomic(path.join(dir, `${dayStamp}.json`), JSON.stringify(summary, null, 2), 'utf8');
  } catch (e) { console.error('[autonomy-store] daily rollup write failed:', e.message); }
  return summary;
}

// The shared maths. Takes rows, not a source, so the single-mode and
// cross-mode readers below cannot drift apart in how they subtract.
function summariseEvidence(orders, label, playbook, contracts, opts) {
  let grossWin = 0, grossLoss = 0, equity = 0, peak = 0, maxDD = 0;
  for (const o of orders) {
    const net = Number(o.netUsd);
    if (!Number.isFinite(net)) continue;
    if (net > 0) grossWin += net; else grossLoss += Math.abs(net);
    equity += net;
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, peak - equity);
  }
  return {
    mode: String(label || 'shadow').toLowerCase(),
    playbook: playbook || null,
    contracts: contracts != null ? contracts : null,
    // Echoed back so a reader can tell an empty result caused by "no trades
    // yet" from one caused by "every trade was over this mode's cap".
    maxRiskUsd: Number.isFinite(Number((opts || {}).maxRiskUsd)) ? Number(opts.maxRiskUsd) : null,
    resolvedTrades: orders.length,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    maxDrawdownUsd: orders.length ? Math.round(maxDD * 100) / 100 : null,
    netUsd: Math.round(equity * 100) / 100,
  };
}

// Cumulative evidence across every day IN ONE MODE — the numbers
// autonomy-gate.js checks a promotion against.
function evidence(dataDir, mode, playbook, contracts, opts) {
  return summariseEvidence(
    resolvedMachineOrders(dataDir, mode, playbook, contracts, opts),
    String(mode || 'shadow').toLowerCase(), playbook, contracts, opts);
}

// The SAME numbers over EVERY recording folder — what a promotion to CONTROL is
// actually earned on (2026-09-23, see RECORDING_FOLDERS above). Kept as a
// separate function rather than a flag so a caller has to choose the complete
// record on purpose; a boolean defaulting the wrong way would quietly restore
// the bug this fixes.
function evidenceAcrossModes(dataDir, modes, playbook, contracts, opts) {
  const list = Array.isArray(modes) && modes.length ? modes : RECORDING_FOLDERS;
  const rows = resolvedMachineOrdersAcrossModes(dataDir, list, playbook, contracts, opts);
  const out = summariseEvidence(rows, list.join('+'), playbook, contracts, opts);
  out.modes = list.slice();
  // Per-folder counts, so "1 resolved" can be told apart from "1 resolved, and
  // the other 7 rows were all filtered out by the cap".
  const byMode = {};
  for (const r of rows) byMode[r.fromMode] = (byMode[r.fromMode] || 0) + 1;
  out.byMode = byMode;
  return out;
}

// ── ONE-TIME MIGRATION to the per-mode layout (2026-08-29) ────────────────
// The original layout put everything in two flat files at the autonomy root:
// shadow-orders.jsonl (BOTH machine orders and Anoop's own trades, told apart
// only by a `kind` field) and shadow-outcomes.jsonl.
//
// Runs at boot, IDEMPOTENT, and NON-DESTRUCTIVE: the legacy files are renamed
// to *.migrated-<stamp> rather than deleted, so a bad migration costs a rename
// to undo. Nothing here overwrites a destination that already has content — if
// the new layout is already populated the legacy files are left exactly where
// they are and the migration reports that it did nothing, because a second
// pass appending the same rows would silently double a track record.
function migrateLegacyLayout(dataDir, opts) {
  const stamp = (opts && opts.stamp) || 'migrated';
  const root = autonomyDir(dataDir);
  const result = { ran: false, machineOrders: 0, humanTrades: 0, outcomes: 0, dailyFiles: 0, notes: [] };
  try {
    if (!fs.existsSync(root)) return result;

    const legacyOrders = path.join(root, 'shadow-orders.jsonl');
    const legacyOutcomes = path.join(root, 'shadow-outcomes.jsonl');
    const legacyDaily = path.join(root, 'daily');
    const hasLegacy = fs.existsSync(legacyOrders) || fs.existsSync(legacyOutcomes) || fs.existsSync(legacyDaily);
    if (!hasLegacy) return result;

    // Refuse to merge into a populated destination — see the header.
    const destOrders = path.join(modeDir(dataDir, 'shadow'), 'orders.jsonl');
    const destHuman = path.join(root, HUMAN_FOLDER, 'trades.jsonl');
    if (fs.existsSync(destOrders) || fs.existsSync(destHuman)) {
      result.notes.push('new layout already populated — legacy files left untouched rather than appended twice');
      return result;
    }

    // orders: split by kind. A row with no kind is a machine order (see
    // isMachineOrder) and belongs to shadow, which is the only mode that has
    // ever run.
    for (const row of readJsonlAt(root, 'shadow-orders.jsonl')) {
      if (row && row.kind === 'human-trade') {
        recordHumanTrade(dataDir, row);
        result.humanTrades++;
      } else if (row) {
        recordOrder(dataDir, row.mode || 'shadow', row);
        result.machineOrders++;
      }
    }
    for (const row of readJsonlAt(root, 'shadow-outcomes.jsonl')) {
      recordOutcome(dataDir, row.mode || 'shadow', row);
      result.outcomes++;
    }

    // daily/ rollups belonged to shadow.
    if (fs.existsSync(legacyDaily)) {
      const destDaily = path.join(modeDir(dataDir, 'shadow'), 'daily');
      fs.mkdirSync(destDaily, { recursive: true });
      for (const f of fs.readdirSync(legacyDaily)) {
        try {
          fs.copyFileSync(path.join(legacyDaily, f), path.join(destDaily, f));
          result.dailyFiles++;
        } catch (e) { result.notes.push(`daily/${f}: ${e.message}`); }
      }
      try { fs.renameSync(legacyDaily, legacyDaily + '.' + stamp); } catch (e) { result.notes.push(e.message); }
    }

    for (const f of [legacyOrders, legacyOutcomes]) {
      if (fs.existsSync(f)) {
        try { fs.renameSync(f, f + '.' + stamp); } catch (e) { result.notes.push(e.message); }
      }
    }

    result.ran = true;
    return result;
  } catch (e) {
    result.notes.push('migration failed: ' + e.message);
    return result;
  }
}

module.exports = {
  autonomyDir, ensureDir, modeDir, ensureModeDir, modeFolder,
  MODE_FOLDER, HUMAN_FOLDER,
  readState, writeState, markShadowDay, DEFAULT_STATE,
  recordDecision, recordOrder, recordOutcome,
  recordHumanTrade, readHumanTrades, recordPlacedOrder, readPlacedOrders, recordApproval, recordIntervention,
  readJsonl, readRootJsonl,
  pendingMachineOrders, resolvedMachineOrders, isBlocked, isMachineOrder,
  resolvedMachineOrdersAcrossModes, RECORDING_FOLDERS,
  rollupDay, evidence, evidenceAcrossModes,
  migrateLegacyLayout,
};
