'use strict';
/* ── autonomy-shadow.js — what the app WOULD have done, recorded ─────────────
 *
 * Moved out of server.js on 2026-10-02 (P5a of the architecture review). 260
 * lines: the autonomy kill switch, the mode accessors, and the three recorders
 * that write what the app would have placed and what Anoop actually did.
 *
 * This is the evidence half of the autonomy ladder. The gate decides whether a
 * playbook has earned the right to act; these functions are what produce the
 * record it reads. autonomyEnabled() travels with them deliberately — it is
 * checked FIRST by every one of them, and a kill switch that lives in a
 * different file from the things it kills is a kill switch someone forgets.
 *
 * ── WHY THIS UNIT CAME OUT ──────────────────────────────────────────────────
 * Measured, not assumed (scripts/measure-units.js, P5_SLICE_PLAN.md): it writes
 * no module state declared elsewhere, and it is contiguous. Of its 16 original
 * dependencies, 7 were plain require()s that this module now takes itself, so
 * the injected contract is 9 names rather than 16. Four of the six sections
 * Phase 5 proposed instead WRITE shared state and cannot be moved at all.
 *
 * ── WHY deps, AND WHY TWO OF THEM ARE GETTERS ───────────────────────────────
 * DATA_DIR and chartSymbolCache are reassigned at runtime — DATA_DIR when the
 * data directory is resolved at startup, chartSymbolCache on every symbol read.
 * A plain property would snapshot whatever they held at create() time. For
 * DATA_DIR that is the dangerous one: a stale value would write the autonomy
 * record into the fallback directory, and the ladder would then be judged on an
 * incomplete ledger while looking perfectly healthy.
 *
 * The same rule, learned the expensive way on 2026-10-01 in this file: a
 * top-level registry read two constants declared 350 lines below, threw during
 * Module._compile, and the crash guard kept a server alive with no HTTP
 * listener while `node --check` and all 3,353 tests passed. Defer the read.
 *
 * Everything below is the original code, verbatim, with only those nine names
 * rewritten to deps.*. No logic changed.
 */

const path = require('path');
const autonomyModes = require('./autonomy-modes');
const autonomyStore = require('./autonomy-store');
const shadowRecorder = require('./shadow-recorder');
const orderOrigin = require('./order-origin');
const detectors = require('./detectors');
const signalLedger = require('./signal-ledger');
const dayRollup = require('./core/day-rollup');

/**
 * @param {object} deps  getActiveRules, tradingDayStampIST, computeNewsStatus,
 *   requireContractSpec, writeLiveTradeToDayRecord, barCache, po3TrendCache —
 *   plus GETTERS for DATA_DIR and chartSymbolCache. Read the header before
 *   passing those two as plain values.
 */
function create(deps) {
  // Hard kill switch (rules.json autonomyEnabled, 2026-08-26). Checked FIRST so
  // that when autonomy is disabled nothing records, nothing resolves and nothing
  // can be toggled on — "only you mode". Fails closed on any error.
  function autonomyEnabled() {
    try { return deps.getActiveRules().autonomyEnabled === true; } catch (e) { return false; }
  }

  function shadowActive() {
    if (!autonomyEnabled()) return false;
    try { return currentAutonomyMode() !== 'off'; }
    catch (e) { return false; }
  }

  // The mode actually in force right now, or 'off'. Reads the persisted state
  // and additionally requires the mode's OWN enable flag (rules.json
  // autonomyModes.<mode>.enabled), so a mode still under construction cannot be
  // entered by a stale state.json left behind from a previous session — the same
  // fail-closed reasoning autonomy-store applies to a corrupt state file.
  function currentAutonomyMode() {
    try {
      const rules = deps.getActiveRules();
      const m = autonomyModes.normaliseMode(autonomyStore.readState(deps.DATA_DIR).mode);
      if (m === 'off') return 'off';
      return autonomyModes.isModeEnabled(rules, m) ? m : 'off';
    } catch (e) { return 'off'; }
  }

  // Should the active mode stay quiet? No mode defaults to silent any more.
  // SHADOW did — it ran WHILE Anoop traded his own account, and on 2026-08-26 its
  // tickets in the chat made a live session confusing enough that he switched the
  // entire feature off. ASSIST is the opposite by construction: showing him the
  // ticket IS the mechanism, so silencing it would remove the mode's only point.
  // `silent` remains a readable config field; it simply has no default-true mode.
  function autonomySilent() {
    try { return autonomyModes.isSilent(deps.getActiveRules(), currentAutonomyMode()); }
    catch (e) { return true; }
  }

  // Market context AS IT IS RIGHT NOW. Captured at the moment of recording and
  // never reconstructed later — a context rebuilt after the fact has already
  // been contaminated by what happened next.
  function shadowMarketContext() {
    const ctx = { day: deps.tradingDayStampIST(Date.now()) };
    try {
      const istMin = Math.floor((Date.now() + 5.5 * 3600000) % 86400000 / 60000);
      const windows = (deps.getActiveRules().sessionWindowsIST || []).map(w => ({ startMin: w.startMin, name: w.name || null }));
      ctx.sessionTier = signalLedger.sessionTierForMinutes(istMin, windows);
      ctx.istHour = Math.floor(istMin / 60);
      const h = deps.po3TrendCache['60'] && deps.po3TrendCache['60'].value;
      ctx.hourTrend = h ? h.label : null;
      ctx.newsBlackout = deps.computeNewsStatus().inBlackout;
      ctx.symbol = deps.chartSymbolCache.symbol;
      ctx.tradingMode = deps.getActiveRules().tradingMode || 'standard';
      // ADX from whatever 1H bars are already cached. Deliberately a CACHE read,
      // never a fetch: this runs on the trade-close and setup-arm paths, and
      // blocking either on the single CDP connection to decorate a record would
      // trade a live path for a nice-to-have field. Absent cache = null, which
      // the discriminator excludes rather than scoring as "not trending".
      try {
        const cached = deps.barCache.get(deps.chartSymbolCache.symbol, '60', 60);
        if (Array.isArray(cached) && cached.length >= 30) {
          const a = detectors.adxSeries(cached, 14);
          const last = a.adx.length - 1;
          if (Number.isFinite(a.adx[last])) {
            ctx.adx = Math.round(a.adx[last] * 10) / 10;
            ctx.diPlusOverMinus = a.plusDI[last] > a.minusDI[last];
          }
        }
      } catch (e) { /* null stays null */ }
      ctx.breakEvenBandUsd = deps.getActiveRules().breakEvenBandUsd || 0;
    } catch (e) { /* partial context is fine; invented context is not */ }
    return ctx;
  }

  // MACHINE side: one row per shadow size, so 4c and 6c are recorded from the
  // SAME signal rather than from two separate runs that could diverge.
  // The gates that actually passed, with their real values. Built from what the
  // monitor had at fire time — never re-derived later from bars that have moved.
  function shadowConfirmReasons(fields, plan) {
    const why = [];
    const px = (v) => (Number.isFinite(v) ? v.toFixed(2) : '?');
    const dir = fields.direction || '?';
    switch (fields.playbook) {
      case 'B':
        why.push(`Liquidity raid: swept ${px(fields.level)} and closed back inside (the trap candle)`);
        if (fields.gapLow != null) why.push(`Displacement FVG ${px(fields.gapLow)}-${px(fields.gapHigh)} in the raid direction (${dir})`);
        why.push(`Entry is a LIMIT at the near gap edge ${px(plan.entry)} — price must retrace to you`);
        why.push(`Stop beyond the SFP wick (${plan.stopSource})`);
        break;
      case 'A':
        // The TIMEFRAME leads. Since 2026-09-01 every engulf watcher is Playbook
        // A, so the playbook name no longer tells you which chart it came from —
        // only this line does, and a 15M engulf read as a 1H one is a different
        // trade entirely.
        why.push(`Engulfing candle closed on ${fields.tfLabel || fields.tfCode} — took out the previous candle's high AND low, and covered its body`);
        why.push('Higher-timeframe gate passed: 1H structure is clean, the 4H agrees, and this candle matches that bias');
        if (fields.structure) why.push(`Playbook C validity gate passed — structure ${fields.structure}, liquidity intact`);
        break;
      // 'C' is retained only for rows written before 2026-09-01, when the 30M/
      // 15M/5M watchers tagged themselves with the validity gate's name. Nothing
      // emits it now. The old third line claimed "NO higher-timeframe alignment
      // was required" — true when it was written, false since the gate went in,
      // and left here it would keep asserting that about historical rows.
      case 'C':
        why.push(`Engulfing candle closed on ${fields.tfLabel || fields.tfCode}`);
        if (fields.structure) why.push(`Playbook C validity gate passed — structure ${fields.structure}`);
        why.push('Recorded before 2026-09-01, when lower-timeframe engulfs were a separate playbook with no higher-timeframe gate');
        break;
      case 'C-ADX':
        // The four gates with their MEASURED values, not just "passed". A row
        // that only says a gate passed cannot be re-checked against the bars it
        // claims to have read, and this record exists to be doubted later.
        why.push(`Regime: ADX ${px(fields.adx)} >= the ${(deps.getActiveRules().playbookCAdx || {}).adxMin ?? 35} floor — strong trend, not chop`);
        why.push(`Direction: +DI ${px(fields.plusDI)} > -DI ${px(fields.minusDI)} — the strong trend is UP`);
        why.push(`Breakout: 1H close ${px(plan.entry)} cleared the prior ${(deps.getActiveRules().playbookCAdx || {}).lookback ?? 10}-bar high ${px(fields.priorHigh)}`);
        why.push('Breakout candle closed green, and this playbook is LONG ONLY — shorts lost in every regime tested');
        why.push(`Stop beyond the entry candle low (${plan.stopSource}); target ${plan.targetR}R`);
        break;
      default:
        if (fields.message) why.push(String(fields.message).slice(0, 200));
    }
    if (fields.message && fields.playbook !== 'B') why.push(String(fields.message).slice(0, 160));
    return why;
  }

  function shadowRecordMachineOrder(plan, extra) {
    if (!shadowActive() || !plan || !plan.plannable) return;
    try {
      // 2026-08-29: sizes now come from autonomyModes, NOT dshV2.shadowSizes.
      //
      // THIS IS THE FIX FOR WHY SHADOW NEVER PRODUCED A SINGLE SCORED ORDER.
      // dshV2.shadowSizes was [4, 6] — sizes chosen for the DSH-V2 breakout
      // experiment, then read by this function for EVERY playbook. At the $300
      // perTradeMaxLoss and MNQ's $2/point, 4 contracts allow only a 37.5-point
      // stop and 6 allow 25. Real Playbook B stops measure a 48.3-point median
      // (range 38.8-72.8 over the cached bars — app/scripts/risk-dist.js), so
      // every single setup was stamped blocked:risk-too-big, and blocked rows are
      // excluded from pendingMachineOrders(). The resolver therefore had nothing
      // to resolve, shadow-outcomes.jsonl was never created, and the CONTROL gate
      // read "0 resolved trades" for shadow's entire life. It would have kept
      // reading zero forever; this was a sizing misconfiguration wearing the
      // costume of an empty track record.
      //
      // Sizes are now [2] — Anoop's real sizeCap AND sizeFloor — so the record
      // describes the account he actually trades and needs no translation to be
      // believed. Decision locked 2026-08-29 (AUTONOMY_MODES_SPEC.md §8).
      const rules = deps.getActiveRules();
      const mode = currentAutonomyMode();
      const sizes = autonomyModes.sizesFor(rules, mode);
      const base = shadowMarketContext();
        // G10: per-symbol point value from rules.json; unknown symbol refuses.
        const contractSpec = deps.requireContractSpec(base.symbol || (extra && extra.symbol) || (plan && plan.symbol));
      // The cap in force for THIS mode — the tighter of the mode's own cap and
      // the global perTradeMaxLoss. CONTROL runs at $200 rather than $300 so its
      // $200 daily ceiling is a real ceiling instead of a limit a single stop-out
      // could overshoot by 46%.
      const maxRiskUsd = autonomyModes.riskCapUsd(rules, mode);
      for (const contracts of sizes) {
        const row = shadowRecorder.buildMachineOrder(
          Object.assign({}, plan, extra || {}),
          Object.assign({}, base, { contracts, pointValue: contractSpec.pointValue, tickSize: contractSpec.tickSize, why: (extra && extra.why) || [] })
        );
        // PRODUCTION FIX 2026-08-26: the first real shadow order recorded a
        // 79.5-point stop as $636 of risk at 4c and $954 at 6c, against a $300
        // per-trade limit. Shadow was recording orders the app would never be
        // allowed to place, which would have built a track record out of
        // impossible trades — exactly what riskGate() prevents in the backtest
        // and what this path was missing.
        //
        // Blocked orders are RECORDED, not dropped: how often a detector
        // proposes an untradeable setup is itself a finding about the detector.
        // They are excluded from evidence by the `blocked` flag instead.
        // Delegated to the pure checker so the rule that decides what a mode may
        // risk lives in exactly one place, and so "unknown risk" is refused here
        // the same way it is everywhere else — a row whose riskUsd failed to
        // compute is the most suspect order in the file, not the safest.
        const riskCheck = autonomyModes.checkOrderRisk(rules, mode, row.riskUsd);
        if (!riskCheck.allowed) {
          row.blocked = 'risk-too-big';
          row.blockedReason = `${riskCheck.reason} (at ${contracts}c)`;
        }
        // Self-describing rows: which mode proposed this, and under which cap.
        // Without these, a row read back later cannot say whether it belonged to
        // the mode being promoted — and evidence for CONTROL must exclude rows
        // recorded under SHADOW's looser $300 cap (spec §8.1). The per-mode
        // folders make that separation structural; these fields make a single
        // row answer the question on its own.
        row.mode = mode;
        row.riskCapUsd = Number.isFinite(maxRiskUsd) ? maxRiskUsd : null;
        autonomyStore.recordOrder(deps.DATA_DIR, mode, row);
      }
    } catch (e) { console.warn('[shadow] machine order not recorded:', e.message); }
  }

  // HUMAN side: every closed trade of his, winner or loser, with the behavioural
  // context his documented failure modes actually live in. Called from
  // deps.writeLiveTradeToDayRecord, the one choke point every closed trade passes.
  function shadowRecordHumanTrade(record, join, dayKey, priorRows) {
    if (!shadowActive() || !record) return;
    try {
      // dayKey and the prior rows are PASSED IN, not recomputed. The caller has
      // already resolved both authoritatively (same day key it writes under,
      // same account slot it loads), and recomputing them here meant the shadow
      // copy could silently disagree with the day record about which day a trade
      // belonged to or which account it came from. The first three captured
      // trades all reported tradeNumberToday:1 because of exactly that kind of
      // divergence — the behavioural fields, which are the most valuable thing
      // this records, were all wrong while looking perfectly plausible.
      const day = dayKey || dayRollup.tradingDayKey(record.at);
      const rules = deps.getActiveRules();
      const band = rules.breakEvenBandUsd || 0;
      // Prior trades TODAY, so trade number / day P&L / gap-since-last are the
      // values that were true BEFORE this trade — not after it.
      const prior = (Array.isArray(priorRows) ? priorRows : [])
        .filter(r => r && r.t != null && r.t < record.at)
        .map(r => ({ at: r.t, pnl: r.pnl, size: r.size }));
      prior.sort((a, b) => a.at - b.at);
      const prev = prior.length ? prior[prior.length - 1] : null;
      const prevPnl = prev && Number.isFinite(prev.pnl) ? prev.pnl : null;

      const ctx = Object.assign(shadowMarketContext(), {
        day,
        signalBacked: join ? !!join.signalBacked : null,
        signalPlaybook: join ? join.playbook : null,
        minutesFromSignal: join ? join.minutesFromSignal : null,
        tradeNumberToday: prior.length + 1,
        contractsSoFarToday: prior.reduce((a, r) => a + (Math.abs(Number(r.size)) || 0), 0),
        dayPnlBefore: prior.reduce((a, r) => a + (Number(r.pnl) || 0), 0),
        minutesSincePrevTrade: (prev && prev.at != null) ? Math.round((record.at - prev.at) / 60000) : null,
        prevTradeOutcome: prevPnl == null ? null : (prevPnl > band ? 'win' : (prevPnl < -band ? 'loss' : 'breakeven')),
        prevSize: prev && prev.size != null ? Math.abs(Number(prev.size)) : null,
        breakEvenBandUsd: band,
      });
      // The live fold re-fires on the same closed trade — the day record is
      // idempotent through its fingerprint merge, but this hook is not, and the
      // first day produced a third shadow row that was a duplicate of the first
      // trade. Same fingerprint the day record dedupes on.
      const fp = record.t + '|' + record.x + '|' + Math.round(Number(record.pnl) * 100) + '|' + record.size;
      // 2026-08-29: his trades live in DATA/autonomy/human/trades.jsonl, ONE
      // stream regardless of which mode is running — see autonomy-store's header
      // for why filing them under the active mode would break the one comparison
      // worth making (his discretion vs the machine on the same market).
      const already = autonomyStore.readHumanTrades(deps.DATA_DIR)
        .some(r => r && r.fingerprint === fp);
      if (already) return;
      const built = shadowRecorder.buildHumanTradeRecord(record, ctx);
      built.fingerprint = fp;
      // ── WHO PLACED THIS? (2026-09-22) ──────────────────────────────────────
      // The fold watches the broker and cannot know. The APP can: it writes down
      // every order it submits. Matching the two is a lookup (order-origin.js), and
      // it fails toward 'anoop' — mislabelling one of HIS trades as the machine's is
      // what corrupts the comparison this stream exists for.
      try {
        const origin = orderOrigin.classifyOrigin(record, autonomyStore.readPlacedOrders(deps.DATA_DIR));
        built.placedBy = origin.placedBy;
        built.placedReason = origin.reason;
      } catch (e) { built.placedBy = 'anoop'; built.placedReason = 'origin check failed'; }
      autonomyStore.recordHumanTrade(deps.DATA_DIR, built);
    } catch (e) { console.warn('[shadow] human trade not recorded:', e.message); }
  }
  return {
    autonomyEnabled, shadowActive, currentAutonomyMode, autonomySilent,
    shadowMarketContext, shadowConfirmReasons, shadowRecordMachineOrder,
    shadowRecordHumanTrade,
  };
}

module.exports = { create };
