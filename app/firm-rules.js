'use strict';
/* ── firm-rules.js — one engine for every prop firm's drawdown (2026-09-29) ──
 *
 * WHY THIS EXISTS
 * rules.json carries ONE firm, written as prose: `firmLimits` is pinned to
 * "Apex Trader Funding / 50K EOD Drawdown Evaluation", and `payout.tiers` only
 * describes Tradeify. Every consumer reads a single field — `eodThresholdDrawdown`
 * (server.js, renderer/app.js, day-plan.js) — and `drawdownType` exists as a
 * string that NOTHING branches on.
 *
 * That is safe for exactly one account shape and quietly wrong for the others.
 * Put a trader on an INTRADAY-trailing account and the app computes the floor
 * from CLOSED days — which is always at or below the real floor — so it reports
 * headroom the trader does not have and stays silent while the firm liquidates
 * them. The failure is not a missing feature; it is a confident wrong number.
 *
 * THE THREE MECHANICS, and why they cannot share one formula:
 *
 *   static               floor = start - amount, forever. Nothing moves it.
 *                        The only type where a peak is irrelevant.
 *
 *   end-of-day-trailing  floor ratchets on each new peak CLOSING balance and
 *                        never falls. Intraday spikes do not move it — that is
 *                        what "end of day" means. account-floor.js already
 *                        implements this correctly and is delegated to here
 *                        rather than reimplemented, so there is one definition.
 *
 *   intraday-trailing    floor ratchets on peak EQUITY INCLUDING UNREALISED,
 *                        touched at any instant. An open trade that runs +$800
 *                        and gives it all back has permanently raised the floor
 *                        by $800. This is the type that kills accounts, and it
 *                        needs an input the EOD path never needed: the highest
 *                        equity ever touched.
 *
 * THE LOAD-BEARING RULE: when the peak input an intraday account requires is
 * missing, this returns floor:null and says what it needs. It does NOT fall
 * back to the end-of-day walk. A floor computed from closed days on an intraday
 * account is systematically TOO LOW, i.e. it errs toward "you have room" on the
 * one question where erring that way ends the account. No answer is recoverable;
 * a confident wrong one is not. Pinned by its own test.
 *
 * PURE. No disk, no clock, no globals — callers pass state in. firm-packs.js
 * owns loading the JSON. Node-only (same class as account-floor.js, which it
 * requires); the renderer reads these numbers from the server's context blocks.
 */

const accountFloor = require('./account-floor.js');

/** The only drawdown mechanics this engine knows how to compute. */
const DRAWDOWN_TYPES = Object.freeze(['static', 'end-of-day-trailing', 'intraday-trailing']);

/** Types whose floor moves with a peak, i.e. where a peak input is mandatory. */
const TRAILING_TYPES = Object.freeze(['end-of-day-trailing', 'intraday-trailing']);

/* ── THE THREE CATEGORIES (2026-09-29) ─────────────────────────────────────
 * Prop Firm Match splits the whole industry into three tabs, and a trader lives
 * under exactly one of them at a time. The app takes the same split, because it
 * is the split the trader already thinks in:
 *
 *   'futures'  CME/COMEX/NYMEX contracts through Tradovate, Rithmic, ProjectX
 *              or NinjaTrader. Apex, Topstep, Take Profit Trader, My Funded
 *              Futures, Tradeify. Limits in DOLLARS, size in CONTRACTS, a
 *              flat-by time, and a session that closes daily and at weekends.
 *
 *   'forex'    FX, indices and metals as contracts-for-difference on MT4/MT5 or
 *              cTrader. FTMO, The5ers, E8, FundedNext, Alpha Capital. Limits in
 *              PERCENT of the initial balance, size in LOTS, plus leverage caps,
 *              weekend-holding restrictions and news windows. Trades Sunday
 *              evening to Friday evening.
 *
 *   'crypto'   The same CFD shape as forex and NOT the same risk surface, which
 *              is why it is a third category rather than a flavour of the
 *              second: the market never closes, so weekend and overnight gaps
 *              hit a live account with nobody watching, daily loss is generally
 *              measured on FLOATING equity because there is no close to measure
 *              from, and perpetual funding accrues against equity continuously.
 *              A weekend-holding rule means something different here, and a
 *              "daily" reset has to be defined rather than assumed.
 *
 * What makes one engine honest rather than a fudge is that the DRAWDOWN
 * MECHANICS ARE THE SAME THREE in all of them. The CFD world says static /
 * end-of-day trailing / equity trailing; the futures world says the last one
 * intraday trailing. Identical computation:
 *
 *   static               floor fixed at start - amount
 *   end-of-day-trailing  floor ratchets on closing balance
 *   intraday-trailing    floor ratchets on peak equity, unrealised included
 *
 * And each world supplies its own proof that the mechanic is a per-PRODUCT
 * fact, never a per-firm one. Futures: Take Profit Trader is end-of-day on the
 * Test and intraday on PRO. Forex: FTMO's 2-Step uses a STATIC 10% max loss
 * while its 1-Step uses an END-OF-DAY TRAILING 10%. Same firm, two products,
 * two mechanics, in both worlds.
 *
 * So `category` does NOT select a different engine. It selects the UNIT the
 * limits are written in, the unit position size is measured in, and which extra
 * rules can exist at all. Everything downstream reads it to know what a number
 * means before it shows it to anyone.
 */
const MARKETS = Object.freeze(['futures', 'forex', 'crypto']);

/** The categories whose limits are written as a percentage of the starting
 *  balance and whose size is measured in lots rather than contracts. */
const PERCENT_MARKETS = Object.freeze(['forex', 'crypto']);

/* How a limit is measured against the account. The CFD world argues about this
 * openly — "balance-based vs equity-based" is a selling point for firms that
 * use balance — and the futures world has the same split without naming it:
 * every futures firm studied SETS the floor from closing balance and BREACHES
 * it on live equity including unrealised.
 *
 *   'equity'   floating P&L counts the instant it happens. Stricter.
 *   'balance'  only closed trades count. A position can sit in drawdown.
 *
 * An unstated basis resolves to 'equity', the stricter reading, for the same
 * reason an unstated failsAccount resolves to true: being wrongly cautious
 * costs a session, being wrongly relaxed costs the account. */
const MEASURED_ON = Object.freeze(['equity', 'balance']);

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Strict numeric read — the same discipline as account-floor.js's strictNum.
 * `Number(null)` is 0 and `Number('')` is 0, so a loose read turns a MISSING
 * balance into a real one, and a missing balance must stay missing rather than
 * become a floor computed against zero.
 */
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Check a firm pack before anything trusts it. Returns every problem found,
 * not just the first — a half-validated pack is how a wrong limit reaches a
 * live account.
 *
 * @param {object} pack
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
function validatePack(pack) {
  const errors = [];
  const warnings = [];
  const p = pack || {};

  if (!p.packId || typeof p.packId !== 'string') errors.push('packId is required');
  if (!p.firm || typeof p.firm !== 'string') errors.push('firm is required');
  if (!p.product || typeof p.product !== 'string') errors.push('product is required');

  const start = num(p.startBalance);
  if (start === null || start <= 0) errors.push('startBalance must be a positive number');

  if (!MARKETS.includes(p.category)) {
    errors.push('category must be one of: ' + MARKETS.join(', ') + ' (got ' + JSON.stringify(p.category) + ')');
  }

  const dd = p.drawdown || {};
  if (!DRAWDOWN_TYPES.includes(dd.type)) {
    errors.push('drawdown.type must be one of: ' + DRAWDOWN_TYPES.join(', ')
      + ' (got ' + JSON.stringify(dd.type) + ')');
  }
  // Exactly one unit. A pack carrying both an absolute and a percentage is not
  // over-specified, it is ambiguous — and the two WILL drift the moment someone
  // edits one of them.
  const amount = num(dd.amount);
  const amountPct = num(dd.amountPct);
  if (amount === null && amountPct === null) {
    errors.push('drawdown needs amount (dollars) or amountPct (percent of startBalance)');
  } else if (amount !== null && amountPct !== null) {
    errors.push('drawdown has BOTH amount and amountPct — pick one, they will drift');
  } else if (amount !== null && amount <= 0) {
    errors.push('drawdown.amount must be a positive number');
  } else if (amountPct !== null && (amountPct <= 0 || amountPct >= 100)) {
    errors.push('drawdown.amountPct must be between 0 and 100 exclusive');
  }
  // A percent-market pack written in dollars is legal but almost always a
  // transcription slip: the firm publishes "10%", and a pack that hardcodes
  // $10,000 is wrong for every account size but one.
  if (PERCENT_MARKETS.includes(p.category) && amount !== null) {
    warnings.push('a ' + p.category + ' pack states drawdown in dollars — these firms publish a percentage, so this pack is size-specific');
  }
  if (p.category === 'futures' && amountPct !== null) {
    warnings.push('a futures pack states drawdown as a percentage — these firms publish dollars, so check the transcription');
  }

  if (dd.locksAtBalance != null && num(dd.locksAtBalance) === null) {
    errors.push('drawdown.locksAtBalance must be a number or null');
  }
  if (dd.measuredOn != null && !MEASURED_ON.includes(dd.measuredOn)) {
    errors.push('drawdown.measuredOn must be one of: ' + MEASURED_ON.join(', '));
  }
  if ((p.dailyLoss || {}).measuredOn != null && !MEASURED_ON.includes(p.dailyLoss.measuredOn)) {
    errors.push('dailyLoss.measuredOn must be one of: ' + MEASURED_ON.join(', '));
  }

  const dl = p.dailyLoss || {};
  if (dl.limit != null) {
    if (num(dl.limit) === null || num(dl.limit) <= 0) errors.push('dailyLoss.limit must be a positive number or null');
    if (typeof dl.failsAccount !== 'boolean') {
      // This is the single most-confused field in the whole domain: on Apex the
      // daily loss limit ENDS THE DAY and the account survives; on other firms
      // the same-named number FAILS the account outright. A pack that does not
      // state which cannot be used to tell a trader what happens next.
      errors.push('dailyLoss.failsAccount must be explicitly true or false when a limit is set');
    }
  }

  // Provenance. A firm number the app cannot trace to a published source is a
  // guess, and a guess here is indistinguishable from a fact to the trader
  // reading it — same doctrine as pattern-memory.js's cited sources.
  if (p.verified !== true) warnings.push('pack is not marked verified — its numbers must be shown as unconfirmed');
  if (!p.source) warnings.push('no source URL recorded');
  if (!p.confirmedOn) warnings.push('no confirmedOn date recorded');

  return { ok: errors.length === 0, errors: errors, warnings: warnings };
}

/**
 * The current drawdown floor, and the distance to it, for ANY pack type.
 *
 * @param {object} o
 * @param {object} o.pack            a validated firm pack
 * @param {number[]} [o.dailyNets]   closed-day net P&L, oldest first (EOD types)
 * @param {number} [o.liveBalance]   current balance, for headroom
 * @param {number} [o.peakEquity]    highest equity EVER touched, unrealised
 *                                   included (intraday-trailing only)
 * @returns {{type:string|null, floor:number|null, headroom:number|null,
 *            locked:boolean, peak:number|null, unlockBalance:number|null,
 *            needs:string[], reason:string|null}}
 */
function resolveDrawdown(o) {
  const opts = o || {};
  const pack = opts.pack || {};
  const dd = pack.drawdown || {};
  const type = dd.type;
  const start = num(pack.startBalance);
  // Resolve the limit into dollars once, here, so every branch below is
  // unit-agnostic. A forex or crypto firm publishes "10%" and means 10% of the
  // INITIAL balance, not of the current one — a percentage of the live balance
  // would shrink the allowance after a loss, which is not what any firm studied
  // does and would tighten the floor exactly when the trader is worst placed.
  const amount = (function () {
    const abs = num(dd.amount);
    if (abs !== null) return abs;
    const pct = num(dd.amountPct);
    if (pct === null || start === null) return null;
    return round2(start * (pct / 100));
  }());
  const balance = num(opts.liveBalance);

  const none = function (reason, needs) {
    return {
      type: DRAWDOWN_TYPES.includes(type) ? type : null,
      category: MARKETS.includes(pack.category) ? pack.category : null,
      floor: null, headroom: null, locked: false, peak: null, unlockBalance: null,
      measuredOn: null, headroomAgainst: null, amount: null, amountPct: null,
      needs: needs || [], reason: reason,
    };
  };

  if (!DRAWDOWN_TYPES.includes(type)) {
    return none('unknown drawdown type ' + JSON.stringify(type) + ' — this engine will not guess a floor', []);
  }
  if (start === null || amount === null || amount <= 0) {
    return none('pack is missing startBalance or drawdown.amount', ['startBalance', 'drawdown.amount']);
  }

  // Where the floor stops trailing. Null means it never locks, which is a real
  // configuration (some firms trail to the target and beyond), so it must be
  // representable rather than defaulted away.
  const lock = dd.locksAtBalance == null ? null : num(dd.locksAtBalance);
  // Which figure the floor is compared against. An 'equity' pack counts
  // floating P&L the instant it happens; a 'balance' pack only counts closed
  // trades. Unstated resolves to 'equity' — the stricter reading — for the same
  // reason an unstated failsAccount resolves to true.
  const measuredOn = MEASURED_ON.includes(dd.measuredOn) ? dd.measuredOn : 'equity';
  const liveEquity = num(opts.liveEquity);
  const against = measuredOn === 'balance'
    ? balance
    : (liveEquity !== null ? liveEquity : balance);

  const withHeadroom = function (floor, peak, locked) {
    return {
      type: type,
      category: MARKETS.includes(pack.category) ? pack.category : null,
      floor: round2(floor),
      // Headroom is measured against whichever figure this pack breaches on,
      // not always the balance. On an equity-measured pack an open loser is
      // already eating the headroom, and reporting the closed balance instead
      // would hide exactly the risk the trader is carrying right now.
      headroom: against === null ? null : round2(against - floor),
      measuredOn: measuredOn,
      headroomAgainst: against === null ? null : round2(against),
      amount: round2(amount),
      amountPct: num(dd.amountPct),
      locked: !!locked,
      peak: peak === null ? null : round2(peak),
      unlockBalance: lock === null ? null : round2(lock + amount),
      needs: [],
      reason: null,
    };
  };

  // ── static ───────────────────────────────────────────────────────────────
  // Nothing moves it, so no peak is needed and none is reported. Returning a
  // peak here would invite a caller to treat it as a trailing account.
  if (type === 'static') {
    return withHeadroom(start - amount, null, true);
  }

  // ── end-of-day-trailing ──────────────────────────────────────────────────
  // Delegated to account-floor.js: it is the tested definition and the renderer
  // and order gate already share it. A second implementation here is exactly
  // the drift this module exists to end.
  if (type === 'end-of-day-trailing') {
    const nets = Array.isArray(opts.dailyNets) ? opts.dailyNets : null;
    if (nets === null) {
      return none('end-of-day-trailing needs the closed-day nets to walk the floor', ['dailyNets']);
    }
    const f = accountFloor.computeTrailingFloor({
      start: start,
      maxDrawdown: amount,
      // A never-locking pack must pass a FINITE sentinel: account-floor.js
      // tests floorLocksAt with Number.isFinite and falls back to start + 100
      // when it fails, so Infinity here would silently lock the floor $100
      // above the start — the opposite of "never locks".
      floorLocksAt: lock === null ? Number.MAX_SAFE_INTEGER : lock,
      dailyNets: nets,
    });
    if (f.floor === null) return none('the trailing floor could not be computed from the pack', []);
    return withHeadroom(f.floor, f.peakBalance, f.locked);
  }

  // ── intraday-trailing ────────────────────────────────────────────────────
  // THE RULE THIS MODULE EXISTS FOR. The peak is the highest equity ever
  // touched, unrealised included — not the peak closing balance. Without it
  // there is no honest floor, and the EOD walk is NOT an acceptable stand-in:
  // it ignores every intraday high, so it always returns a floor at or BELOW
  // the true one and overstates headroom on the exact account type where
  // overstating headroom is fatal. Say what is missing instead.
  const peak = num(opts.peakEquity);
  if (peak === null) {
    return none(
      'intraday-trailing needs the highest equity ever touched (unrealised included); '
        + 'the closed-day walk would understate the floor and overstate headroom',
      ['peakEquity']
    );
  }
  // The floor never falls below its opening value, and ratchets with the peak.
  let floor = Math.max(start - amount, peak - amount);
  let locked = false;
  if (lock !== null && floor >= lock) { floor = lock; locked = true; }
  return withHeadroom(floor, peak, locked);
}

/**
 * Where the day stands against the firm's daily loss limit.
 *
 * `failsAccount` is carried through untouched because it is the difference
 * between "your day is over, come back at the reset" and "your account is
 * gone" — two outcomes the same number produces at different firms.
 *
 * @param {object} o
 * @param {object} o.pack
 * @param {number} [o.dayPnl]  today's P&L, negative for a loss
 */
function resolveDailyLoss(o) {
  const opts = o || {};
  const pack = opts.pack || {};
  const dl = pack.dailyLoss || {};
  const start = num(pack.startBalance);

  // Same unit resolution as the drawdown: futures firms publish a dollar figure,
  // forex and crypto firms publish a percentage of the INITIAL balance.
  const limit = (function () {
    const abs = num(dl.limit);
    if (abs !== null) return abs;
    const pct = num(dl.limitPct);
    if (pct === null || start === null) return null;
    return round2(start * (pct / 100));
  }());

  // 'equity' counts an open loser against the day immediately; 'balance' only
  // counts closed trades. This is the single detail that matters more than the
  // headline percentage in the forex world, and the futures firms all behave as
  // 'equity' whether or not they say so. Unstated resolves to the stricter one.
  const measuredOn = MEASURED_ON.includes(dl.measuredOn) ? dl.measuredOn : 'equity';
  const dayPnl = num(opts.dayPnl);
  const openPnl = num(opts.openPnl);
  const effective = measuredOn === 'balance'
    ? dayPnl
    : (dayPnl === null ? null : dayPnl + (openPnl === null ? 0 : openPnl));

  if (limit === null || limit <= 0) {
    return {
      limit: null, limitPct: num(dl.limitPct), failsAccount: null, hit: false,
      remaining: null, measuredOn: measuredOn, resetET: dl.resetET || null,
      resetLocal: dl.resetLocal || null, countedLoss: null,
    };
  }
  const loss = effective === null ? null : Math.max(0, -effective);
  return {
    limit: limit,
    limitPct: num(dl.limitPct),
    failsAccount: dl.failsAccount === true,
    hit: loss === null ? false : loss >= limit,
    remaining: loss === null ? null : round2(limit - loss),
    measuredOn: measuredOn,
    countedLoss: loss === null ? null : round2(loss),
    // Futures firms reset on a US Eastern clock (Apex 18:00 ET). Forex and
    // crypto firms reset on their BROKER'S server clock, which is usually a
    // GMT+2/+3 offset and is not the trader's midnight, not New York's, and not
    // the exchange's. Carrying both fields keeps a pack from having to lie in
    // the one it does not use.
    resetET: dl.resetET || null,
    resetLocal: dl.resetLocal || null,
  };
}

/**
 * One line describing the pack, for a context block or the UI. Unverified packs
 * say so in the line itself — a caveat that lives only in a JSON field is a
 * caveat the trader never sees.
 */
function describePack(pack) {
  const p = pack || {};
  const dd = p.drawdown || {};
  const bits = [p.firm, p.product].filter(Boolean).join(' — ');
  const type = DRAWDOWN_TYPES.includes(dd.type) ? dd.type : 'unknown drawdown';
  // Say the limit in the unit the FIRM publishes it in. A forex trader knows
  // their account as "10% max loss"; rendering it as $10,000 is a translation
  // they then have to undo, and it silently hides that the same pack serves
  // every account size.
  const pct = num(dd.amountPct);
  const abs = num(dd.amount);
  const tail = pct !== null ? (type + ' ' + pct + '%')
    : (abs !== null ? (type + ' $' + abs.toLocaleString('en-US')) : type);
  const cat = MARKETS.includes(p.category) ? p.category : 'uncategorised';
  return (p.verified === true ? '' : '⚠ UNCONFIRMED — ') + '[' + cat + '] ' + bits + ' (' + tail + ')';
}

module.exports = {
  DRAWDOWN_TYPES,
  TRAILING_TYPES,
  MARKETS,
  PERCENT_MARKETS,
  MEASURED_ON,
  validatePack,
  resolveDrawdown,
  resolveDailyLoss,
  describePack,
};
