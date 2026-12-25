'use strict';
/* ── prop-risk-check.js — Item 2 (Odds/Risk/Sizing): PASS/WARN/BLOCK ────────
 * Every ENTRY ticket is checked against the nine prop limits before it can
 * reach the order path. Returns a three-tier verdict with a plain reason per
 * check, so the GO/NO-GO badge shows real data, not sample data.
 *
 * CLOSING IS NEVER BLOCKED (plan §4): a close ticket returns PASS without
 * running the entry checks — getting out must always be possible.
 *
 * THE NINE CHECKS (plan §4) and their severity:
 *   BLOCK (hard, account-fatal or hard rule):
 *     1. daily stop        — risk at the stop vs daily-stop remaining
 *     2. distance to floor — risk vs balance-minus-trailing-floor
 *     3. size cap          — size vs rules.sizeCap
 *     4. scaling tier      — size vs tierCap(profitEOD) (when scalingTiers set)
 *     5. trades per day    — today's count vs rules.tradesPerDay
 *     6. Break after a loss — cooldown after a loss (rules.cooldownMinutes; unset = none)
 *   WARN (advisory, discipline):
 *     7. session window    — now inside a configured session window
 *     8. news windows      — now inside a red-folder news window
 *     9. reward:risk       — |target-entry| >= 2 × |entry-stop|
 *
 * PURE. No disk, no clock, no globals. Reuses position-sizing.js for the
 * budget terms (daily-stop remaining, cushion, tier cap) so the two can never
 * drift, and session-windows.js for the IST clock.
 */

const {
  contractSpec, roundTripFees, effectiveDailyStop, dailyStopRemaining,
  cushionRemaining, tierCap, normalizeSide, DEFAULT_SLIPPAGE_TICKS,
} = require('./position-sizing');
const { istMinutesOf } = require('./session-windows');

function finite(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Dollars the trade loses if the stop fills, incl. slippage + round-trip fees. */
function tradeRiskUsd(ticket, rules, slippageTicks) {
  const { spec } = contractSpec(rules, ticket.symbol);
  const fees = roundTripFees(rules, ticket.symbol);
  const entry = finite(ticket.entry);
  const stop = finite(ticket.stop);
  const size = finite(ticket.size);
  if (!spec || entry === null || stop === null || size === null || size <= 0) return null;
  const ticks = (slippageTicks != null && slippageTicks >= 0) ? slippageTicks : DEFAULT_SLIPPAGE_TICKS;
  const dollarPerTick = spec.tickSize !== null ? spec.pointValue * spec.tickSize : 0;
  const distance = Math.abs(entry - stop);
  const riskPerContract = distance * spec.pointValue + ticks * dollarPerTick + fees.value;
  return round2(riskPerContract * size);
}

/** True when istMin is inside the window (handles windows that cross IST midnight). */
function inSessionWindow(istMin, w) {
  if (!w) return false;
  const s = finite(w.startMin), e = finite(w.endMin);
  if (s === null || e === null) return false;
  if (w.crossesIstMidnight) return istMin >= s || istMin <= e;
  return istMin >= s && istMin <= e;
}

function add(checks, id, label, status, reason) {
  checks.push({ id, label, status, reason });
}

// B4 (NEXT-STEPS step 2): only SESSION_WINDOW and NEWS_WINDOW are user-controllable.
// Every other check is account-fatal and always 'block' — it rejects any downgrade.
const CONTROLLABLE_SEVERITY = { SESSION_WINDOW: true, NEWS_WINDOW: true };
const VALID_SEVERITY = ['off', 'warn', 'block'];

function resolveSeverity(code, rules) {
  if (CONTROLLABLE_SEVERITY[code]) {
    const sev = rules && rules.riskCheck && rules.riskCheck.severity && rules.riskCheck.severity[code];
    return (typeof sev === 'string' && VALID_SEVERITY.indexOf(sev) >= 0) ? sev : 'warn';
  }
  return 'block';
}

/**
 * @param {object} input
 *   ticket { symbol, side, entry, stop, target, size, closing }
 *   rules      — getActiveRules() shape
 *   account    — { stage, start, maxDrawdown, floorLocksAt, dailyNets, liveBalance, todayRealizedPnL, profitEOD }
 *   today      — { tradeCount, lastLossAtMs }
 *   nowMs      — epoch ms
 *   newsWindows — [{ startMs, endMs }] (red-folder)
 *   slippageTicks — optional, default 1
 * @returns {{verdict:'PASS'|'WARN'|'BLOCK', closing:boolean, checks:Array, reason:string|null}}
 */
function checkTicket(input) {
  const o = input || {};
  const ticket = o.ticket || {};
  const rules = o.rules || {};
  const account = o.account || {};
  const today = o.today || {};
  const nowMs = finite(o.nowMs);
  const newsWindows = Array.isArray(o.newsWindows) ? o.newsWindows : [];
  const skipCore = !!o.skipCore; // size cap + trades/day are delegated to trade-confirm-rules.checkTradeAllowed
  const checks = [];

  if (ticket.closing) {
    add(checks, 'closing', 'Closing', 'pass', 'closing a position is never blocked');
    return { verdict: 'PASS', closing: true, checks, reason: null };
  }

  const side = normalizeSide(ticket.side);
  const entry = finite(ticket.entry);
  const stop = finite(ticket.stop);
  const target = finite(ticket.target);
  const size = finite(ticket.size);
  const { spec } = contractSpec(rules, ticket.symbol);

  // Format / validity (a malformed ticket is a BLOCK, never a silent pass).
  if (!spec) {
    add(checks, 'symbol', 'Symbol', 'block', 'unknown symbol ' + String(ticket.symbol || '?') + ': no point value in rules.json contracts');
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }
  if (entry === null || stop === null) {
    add(checks, 'format', 'Entry / stop', 'block', 'entry and stop prices are required');
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }
  if (!side) {
    add(checks, 'side', 'Side', 'block', 'invalid side: ' + String(ticket.side));
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }
  if (side === 'buy' && stop >= entry) {
    add(checks, 'side', 'Side', 'block', 'buy stop ' + stop + ' is at or above entry ' + entry);
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }
  if (side === 'sell' && stop <= entry) {
    add(checks, 'side', 'Side', 'block', 'sell stop ' + stop + ' is at or below entry ' + entry);
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }
  if (size === null || size <= 0) {
    add(checks, 'size', 'Size', 'block', 'a size is required');
    return { verdict: 'BLOCK', closing: false, checks, reason: checks[0].reason };
  }

  const totalRisk = tradeRiskUsd(ticket, rules, o.slippageTicks);
  const stopDistance = Math.abs(entry - stop);

  // 1. daily stop
  const effStop = effectiveDailyStop(rules, account.stage);
  const dsRemaining = dailyStopRemaining(rules, account.stage, account.todayRealizedPnL);
  if (dsRemaining !== null && totalRisk !== null && totalRisk > dsRemaining) {
    add(checks, 'dailyStop', 'Daily stop', 'block',
      'risks $' + round2(totalRisk) + ' at the stop; only $' + round2(dsRemaining) + ' left before the daily stop ($' + round2(effStop) + ')');
  } else {
    add(checks, 'dailyStop', 'Daily stop', 'pass', 'risk $' + (totalRisk !== null ? round2(totalRisk) : '?') + ' fits the $' + (dsRemaining !== null ? round2(dsRemaining) : '?') + ' remaining');
  }

  // 2. distance to floor
  const cush = cushionRemaining(rules, account);
  const distanceToFloor = (cush.floor !== null && account.liveBalance != null) ? Math.max(0, account.liveBalance - cush.floor) : null;
  if (distanceToFloor !== null && totalRisk !== null && totalRisk > distanceToFloor) {
    add(checks, 'floor', 'Distance to floor', 'block',
      'risks $' + round2(totalRisk) + '; only $' + round2(distanceToFloor) + ' from the drawdown floor');
  } else {
    add(checks, 'floor', 'Distance to floor', 'pass', 'risk fits the $' + (distanceToFloor !== null ? round2(distanceToFloor) : '?') + ' to the floor');
  }

  // 3. size cap (delegated to checkTradeAllowed when skipCore)
  if (!skipCore) {
    const sizeCap = finite(rules.sizeCap);
    if (sizeCap !== null && size > sizeCap) {
      add(checks, 'sizeCap', 'Size cap', 'block', 'size ' + size + ' exceeds the cap of ' + sizeCap);
    } else {
      add(checks, 'sizeCap', 'Size cap', 'pass', 'size ' + size + ' is within the cap of ' + (sizeCap !== null ? sizeCap : '—'));
    }
  }

  // 4. scaling tier
  const tiers = Array.isArray(rules.scalingTiers) ? rules.scalingTiers : [];
  const scalingCap = tiers.length > 0 ? tierCap(tiers, account.profitEOD) : null;
  if (scalingCap !== null && size > scalingCap) {
    add(checks, 'scalingTier', 'Scaling tier', 'block', 'size ' + size + ' exceeds the scaling tier cap of ' + scalingCap);
  } else {
    add(checks, 'scalingTier', 'Scaling tier', 'pass', scalingCap !== null ? 'size ' + size + ' within the tier cap of ' + scalingCap : 'no scaling ladder configured');
  }

  // 5. trades per day (delegated to checkTradeAllowed when skipCore)
  if (!skipCore) {
    const tradesPerDay = finite(rules.tradesPerDay);
    const tradeCount = finite(today.tradeCount) !== null ? finite(today.tradeCount) : 0;
    if (tradesPerDay !== null && tradeCount >= tradesPerDay) {
      add(checks, 'tradesPerDay', 'Trades per day', 'block', 'already ' + tradeCount + ' trades today, cap is ' + tradesPerDay);
    } else {
      add(checks, 'tradesPerDay', 'Trades per day', 'pass', tradeCount + ' of ' + (tradesPerDay !== null ? tradesPerDay : '—') + ' trades today');
    }
  }

  // 6. Break after a loss (rules.cooldownMinutes; unset or 0 = no break rule, 2026-11-24)
  const cooldownMinutes = finite(rules.cooldownMinutes);
  const lastLossAtMs = finite(today.lastLossAtMs);
  if (!(cooldownMinutes > 0)) {
    add(checks, 'cooldown', 'Break after a loss', 'pass', 'no break rule set');
  } else if (lastLossAtMs !== null && nowMs !== null && (nowMs - lastLossAtMs) < cooldownMinutes * 60000 && (nowMs - lastLossAtMs) >= 0) {
    const leftMin = Math.ceil((cooldownMinutes * 60000 - (nowMs - lastLossAtMs)) / 60000);
    add(checks, 'cooldown', 'Break after a loss', 'block', cooldownMinutes + '-min break after a loss: ' + leftMin + ' min left');
  } else {
    add(checks, 'cooldown', 'Break after a loss', 'pass', 'cooldown satisfied');
  }

  // 7. session window
  const windows = Array.isArray(rules.sessionWindowsIST) ? rules.sessionWindowsIST : [];
  let inWindow = true;
  if (nowMs !== null && windows.length > 0) {
    const istMin = istMinutesOf(nowMs);
    inWindow = windows.some((w) => inSessionWindow(istMin, w));
  }
  if (nowMs !== null && windows.length > 0 && !inWindow) {
    const sev = resolveSeverity('SESSION_WINDOW', rules);
    add(checks, 'session', 'Session window', sev === 'block' ? 'block' : sev === 'warn' ? 'warn' : 'pass', sev === 'off' ? 'outside a session window (check off)' : 'outside every configured session window');
  } else {
    add(checks, 'session', 'Session window', 'pass', windows.length === 0 ? 'no session windows configured' : 'inside a session window');
  }

  // 8. news windows
  const inNews = nowMs !== null && newsWindows.some((w) => {
    const s = finite(w && w.startMs), e = finite(w && w.endMs);
    return s !== null && e !== null && nowMs >= s && nowMs <= e;
  });
  // 2026-11-20 Anoop: news is shown, never judged. Taking or skipping a trade around news is the trader's choice.
  // Information only: it never warns or blocks, whatever the old NEWS_WINDOW setting says.
  if (inNews) {
    add(checks, 'news', 'News window', 'pass', 'inside a red-folder news window (information only: your choice)');
  } else {
    add(checks, 'news', 'News window', 'pass', 'no news window active');
  }

  // 9. reward:risk >= 1:2
  if (target !== null) {
    const reward = side === 'buy' ? target - entry : entry - target;
    if (reward > 0 && stopDistance > 0 && reward < 2 * stopDistance) {
      add(checks, 'rewardRisk', 'Reward : risk', 'warn',
        'reward:risk is ' + (reward / stopDistance).toFixed(1) + ':1, below the 1:2 minimum');
    } else {
      add(checks, 'rewardRisk', 'Reward : risk', 'pass', 'reward:risk is ' + (reward / stopDistance).toFixed(1) + ':1');
    }
  } else {
    add(checks, 'rewardRisk', 'Reward : risk', 'pass', 'no target supplied');
  }

  const blocked = checks.find((c) => c.status === 'block');
  const warned = checks.find((c) => c.status === 'warn');
  const verdict = blocked ? 'BLOCK' : (warned ? 'WARN' : 'PASS');
  const reason = blocked ? blocked.reason : (warned ? warned.reason : null);

  return { verdict, closing: false, checks, reason };
}

module.exports = { checkTicket, tradeRiskUsd, inSessionWindow, resolveSeverity, CONTROLLABLE_SEVERITY, VALID_SEVERITY };
