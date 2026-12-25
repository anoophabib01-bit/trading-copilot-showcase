'use strict';
/* ── autonomy-ticket.js — a fired setup becomes an APPROVABLE ticket (2026-09-22) ──
 *
 * WHY THIS EXISTS
 * armSetup() is the single choke point every confirmed setup passes through. It
 * already records a shadow machine order and posts a shadow-ticket into chat —
 * but a chat line is NOT a ticket. The thing with a Confirm button is
 * renderTradeTicketCard(), fed by 'trade-ticket-suggested', and until now the
 * ONLY producer of that message was the Judge's TRADE_TICKET line inside the
 * debate flow.
 *
 * So the documented ASSIST mode was only half built. autonomy-gate.js says ASSIST
 * means "the app decides and shows a ticket; ANOOP APPROVES EACH ONE; the app
 * then places it". The app decided. Nothing he could approve ever appeared.
 * This module is the missing half: it answers "should this fired setup become an
 * approvable ticket, in this mode?" and returns the exact payload
 * renderTradeTicketCard already consumes.
 *
 * IT PLACES NOTHING. handleTradeConfirm remains the only code path that can open
 * a position. Everything that actually guards money — sizeCap, the day stop,
 * drawdown headroom, the per-trade risk ceiling, the order gateway — still runs
 * server-side at CONFIRM time and is untouched by this file. This decides only
 * whether a ticket is OFFERED; it can never decide that an order goes out.
 *
 * ── THE ENFORCEMENT THIS ADDS ──────────────────────────────────────────────
 * playbook-registry.canExecute() was written to answer "may this playbook ever
 * place an order?", and it was called ONLY from its own unit test. So
 * shadowOnly:true was a label the UI drew and nothing consulted. That was
 * harmless for exactly one reason: no setup could become an order at all. The
 * moment a ticket exists it stops being harmless — a "recording only" promise
 * that nothing enforces is worse than no promise, because the registry row says
 * 'shadow' while the order path has never heard of it. Routing every ticket
 * decision through canExecute() is what makes that promise real.
 *
 * ── FAIL-CLOSED, AND EVERY REFUSAL IS NAMED ────────────────────────────────
 * Same discipline as autonomy-modes.strictNumber and oversize-guard's unreadable
 * size: an unknown is never the safe case. A missing plan, an unpriceable
 * symbol, an absent point value or a mode module that failed to load all produce
 * a refusal, not a permissive default. And the refusals carry the reason,
 * because "how often did a detector propose a setup this mode may not take" is a
 * finding about the detector and it is unanswerable if every refusal is the word
 * 'no'.
 *
 * PURE. Reads config and a plan; returns a decision. Writes nothing, places
 * nothing, imports nothing. Unit-tested in test/autonomy-ticket.test.js — against
 * the REAL playbook-registry and autonomy-modes, not stubs, because the whole
 * point of this file is that those two are now load-bearing.
 */

// A direction word to a broker side. Anything else is REFUSED rather than
// defaulted, because a guessed side is how a long quietly becomes a short.
const SIDE_FOR_DIRECTION = Object.freeze({ BULLISH: 'buy', BEARISH: 'sell' });

// armSetup plans a 'C' (or the retired 'LTF-ENGULF') as Playbook A — see its own
// aliasing. The registry must be asked about the SAME id, or it gets asked about
// the validity GATE and refuses every engulf on a technicality.
function canonicalPlaybook(playbook) {
  const p = String(playbook || '');
  return (p === 'C' || p === 'LTF-ENGULF') ? 'A' : p;
}

// Number(null), Number('') and Number([]) are all 0 and 0 is finite, so a plain
// isFinite check reads a MISSING price as a real one at zero. Same trap
// autonomy-modes.strictNumber was written for.
function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean' || Array.isArray(v) || typeof v === 'object') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function refuse(reason, extra) {
  return Object.assign({ emit: false, reason: reason, payload: null }, extra || {});
}

/**
 * Should this fired setup be OFFERED to Anoop as an approvable ticket?
 *
 * @param {object} input
 *   rules          active rules (rules.json)
 *   mode           the active autonomy mode ('off'|'shadow'|'assist'|'live')
 *   playbook       the playbook id that fired (may be 'C'/'LTF-ENGULF')
 *   plan           the result of playbook-spec.planEntry()
 *   symbol         the chart symbol the setup belongs to
 *   setupId        the stable setup id (becomes sourceVerdictId)
 *   pointValue     $ per point for that symbol, from the contracts block
 *   registry       the playbook-registry module
 *   autonomyModes  the autonomy-modes module
 * @returns {{emit:boolean, reason:string, payload:object|null, mode?:string,
 *            playbook?:string, riskUsd?:number}}
 */
function decideTicket(input) {
  const i = input || {};
  const rules = i.rules || {};
  const registry = i.registry;
  const autonomyModes = i.autonomyModes;

  // An absent module is not "no restriction" — it is a decision that cannot be
  // made, and a decision that cannot be made must not produce a ticket.
  if (!autonomyModes || typeof autonomyModes.canExecute !== 'function') {
    return refuse('autonomy-modes is unavailable — refusing rather than assuming a mode may act');
  }
  if (!registry || typeof registry.canExecute !== 'function') {
    return refuse('playbook-registry is unavailable — no ticket without the shadowOnly promise being enforceable');
  }

  const mode = (typeof autonomyModes.normaliseMode === 'function')
    ? autonomyModes.normaliseMode(i.mode)
    : String(i.mode || 'off');

  if (!autonomyModes.canExecute(mode)) {
    return refuse('mode ' + String(mode).toUpperCase() + ' cannot place orders — nothing is offered', { mode: mode });
  }
  if (typeof autonomyModes.isModeEnabled === 'function' && !autonomyModes.isModeEnabled(rules, mode)) {
    return refuse(String(mode).toUpperCase() + ' is switched off in rules.json (or autonomyEnabled is false)', { mode: mode });
  }
  if (typeof autonomyModes.isSilent === 'function' && autonomyModes.isSilent(rules, mode)) {
    return refuse(String(mode).toUpperCase() + ' is silent — the setup is recorded, not offered', { mode: mode });
  }

  const playbook = canonicalPlaybook(i.playbook);

  // THE registry check, and the reason this module exists: it is what turns
  // shadowOnly from a drawn label into an enforced one.
  const verdict = registry.canExecute(rules, playbook, mode, autonomyModes);
  if (!verdict || verdict.allowed !== true) {
    return refuse((verdict && verdict.reason) || 'the registry did not allow this playbook',
      { mode: mode, playbook: playbook });
  }

  const plan = i.plan;
  if (!plan || typeof plan !== 'object') {
    return refuse('no plan was produced for this setup', { mode: mode, playbook: playbook });
  }
  if (plan.plannable !== true) {
    return refuse('the plan is not plannable' + (plan.reason ? (': ' + plan.reason) : ''),
      { mode: mode, playbook: playbook });
  }

  const side = SIDE_FOR_DIRECTION[String(plan.direction || '').toUpperCase()];
  if (!side) {
    return refuse('direction "' + plan.direction + '" is neither BULLISH nor BEARISH',
      { mode: mode, playbook: playbook });
  }

  const entry = finiteOrNull(plan.entry);
  const stop = finiteOrNull(plan.stop);
  const target = finiteOrNull(plan.target);
  if (entry == null || stop == null || target == null) {
    return refuse('entry/stop/target is not fully priced — a ticket with a missing level is not approvable',
      { mode: mode, playbook: playbook });
  }

  const symbol = i.symbol ? String(i.symbol) : '';
  if (!symbol) {
    return refuse('the chart symbol is not known — an order cannot be addressed',
      { mode: mode, playbook: playbook });
  }

  const sizes = (typeof autonomyModes.sizesFor === 'function') ? autonomyModes.sizesFor(rules, mode) : [];
  const size = Array.isArray(sizes) ? sizes[0] : null;
  const qty = finiteOrNull(size);
  if (qty == null || qty <= 0 || Math.floor(qty) !== qty) {
    return refuse('no whole contract size is configured for ' + String(mode).toUpperCase(),
      { mode: mode, playbook: playbook });
  }

  const pointValue = finiteOrNull(i.pointValue);
  if (pointValue == null || pointValue <= 0) {
    return refuse('the point value for ' + symbol + ' is unknown — an unpriced ticket is refused rather than assumed small',
      { mode: mode, playbook: playbook });
  }

  const riskPoints = Math.abs(entry - stop);
  if (!(riskPoints > 0)) {
    return refuse('the stop sits level with the entry — there is no risk to size against',
      { mode: mode, playbook: playbook });
  }
  const riskUsd = riskPoints * pointValue * qty;

  const risk = (typeof autonomyModes.checkOrderRisk === 'function')
    ? autonomyModes.checkOrderRisk(rules, mode, riskUsd)
    : { allowed: true };
  if (!risk || risk.allowed !== true) {
    return refuse((risk && risk.reason) || 'the per-trade risk check refused this setup',
      { mode: mode, playbook: playbook, riskUsd: riskUsd });
  }

  return {
    emit: true,
    reason: playbook + ' may place orders in ' + String(mode).toUpperCase()
      + ' and risks $' + riskUsd.toFixed(0) + ' at ' + qty + ' contract(s)',
    mode: mode,
    playbook: playbook,
    riskUsd: Math.round(riskUsd * 100) / 100,
    payload: {
      // Stable per setup, which also gives free double-submit protection: the
      // confirm dedup refuses a second confirm of the same sourceVerdictId.
      sourceVerdictId: 'setup-' + String(i.setupId || 'unknown'),
      side: side,
      size: qty,
      stopPrice: stop,
      targetPrice: target,
      symbol: symbol,
      playbook: playbook,
      entry: entry,
      riskUsd: Math.round(riskUsd * 100) / 100,
      mode: mode,
    },
  };
}

module.exports = { decideTicket, canonicalPlaybook, SIDE_FOR_DIRECTION };
