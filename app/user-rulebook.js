'use strict';
// ── One rulebook, set by the user (2026-11-18, Anoop) ───────────────────────
// Spec: docs/superpowers/specs/2026-11-18-my-limits-popup-design.md
// A cloud desk starts with every personal rule "off" until the trader sets it.
// This file is the pure half: resolve unset style rules to null, turn nulls into
// off values every existing guard can never hit, and wipe pre-rulebook defaults
// once. No I/O.

const styleRules = require('./style-rules');
const { FIELDS, STYLES, resolveStyles } = styleRules;
const { isoWeekKey } = require('./week-rollup');

const OFF = 1e9;

const _blank = {};
for (const k of Object.keys(FIELDS)) _blank[k] = null;
_blank.breakAfterLossOnly = false;
_blank.lossesInARow = 0;
const CLOUD_STYLE_DEFAULTS = Object.freeze({
  standard: Object.freeze(Object.assign({}, _blank)),
  scalper: Object.freeze(Object.assign({}, _blank)),
});

// N4c (2026-11-24): one set of rules per account on a cloud desk. Scalper always mirrors Standard (scalperSame is
// forced): the server rulebook, edited in the web app's My rules, has no styles. This also ends the style-switch
// bug, where switching to Scalper made the next rules poll write the old style's numbers into the new style's row.
function resolveCloudStyles(raw, todayIST) {
  const r = raw || {};
  const out = resolveStyles(r, todayIST, CLOUD_STYLE_DEFAULTS);
  out.scalper = Object.assign({}, out.standard);
  return out;
}

// Forex sizes are lots in 0.01 steps (0.01 is the smallest order); futures sizes are whole contracts.
const FOREX_MIN_LOT = 0.01;

// The day's loss tiers from one day stop: yellow / red / hard at 50% / 70% / 100% of it. The one rule both the cloud
// rulebook and server.js forexDayTiers use (the futures file's 250 / 350 / 500 has the same shape).
function dayStopTiers(stop) {
  return { yellow: -Math.round(stop * 0.5), red: -Math.round(stop * 0.7), hard: -stop };
}

function applyUnsetOff(rules, { styleValues, rulebook, webTiers, firmMaxContracts, market }) {
  const sv = styleValues || {};
  const rb = rulebook || {};
  const out = Object.assign({}, rules);
  const notSet = [];
  const unset = (k) => sv[k] === null || sv[k] === undefined;
  const mark = (k, fn) => { if (unset(k)) { notSet.push(k); fn(); } };
  mark('tradesPerSession', () => { out.tradesPerSession = OFF; });
  mark('tradesPerDay', () => { out.tradesPerDay = OFF; });
  // Day stop and loss tiers (ruling 2026-11-18): the owner's tiers (DEFAULT_RULES' -250/-350/-500, or any in the file)
  // never apply on a cloud desk. The tiers come from the web My rules row (webTiers, connector-results.dayTiersFromWeb)
  // and/or the rulebook day stop (dayStopTiers); with both, the stricter hard line wins. With neither, every tier is
  // off and the day stop row reads not set. The day stop both stages read is that same effective line.
  const dayCands = [webTiers || null, unset('dayStopUsd') ? null : dayStopTiers(Number(sv.dayStopUsd))].filter(Boolean);
  if (!dayCands.length) {
    notSet.push('dayStopUsd');
    out.dayStop = Object.assign({}, rules.dayStop || {}, { eval: OFF, funded: OFF });
    out.dailyLossTiers = { yellow: -OFF, red: -OFF, hard: -OFF };
  } else {
    const tiers = dayCands.reduce((a, b) => (Math.abs(b.hard) < Math.abs(a.hard) ? b : a));
    out.dailyLossTiers = Object.assign({}, tiers);
    out.dayStop = Object.assign({}, rules.dayStop || {}, { eval: Math.abs(tiers.hard), funded: Math.abs(tiers.hard) });
  }
  mark('perTradeStopUsd', () => { out.perTradeMaxLoss = OFF; });
  // autoProtection (ruling 2026-11-18): the rulebook's per-trade stop owns its stop. Set: both stages' stopLossUsd is
  // that value (enabled as the file has it). The rulebook has no target row, so there is no target (null), even where
  // the file still carries the old starter's 400; position-protection enforces a stop-only band. Unset: off.
  const ap = rules.autoProtection && typeof rules.autoProtection === 'object' ? rules.autoProtection : {};
  if (unset('perTradeStopUsd')) out.autoProtection = Object.assign({}, ap, { enabled: false });
  else {
    const stop = Number(sv.perTradeStopUsd);
    const stage = (k) => Object.assign({}, ap[k] || {}, { stopLossUsd: stop, takeProfitUsd: null });
    out.autoProtection = Object.assign({}, ap, { stopLossUsd: stop, takeProfitUsd: null, eval: stage('eval'), funded: stage('funded') });
  }
  mark('breakMinutes', () => { out.cooldownMinutes = 0; });
  mark('maxHoldMinutes', () => { out.maxHoldSeconds = OFF; });
  // The size floor is not a rulebook row: the smallest order (1 contract, 0.01 lot), and never above a set cap,
  // so a forex cap under 1 lot (or any cap) is not blocked by a floor above it.
  const minSize = market === 'forex' ? FOREX_MIN_LOT : 1;
  if (typeof rb.sizeCap === 'number') {
    out.sizeCap = rb.sizeCap;
    out.sizeFloor = Math.min(minSize, rb.sizeCap);
  } else {
    out.sizeCap = firmMaxContracts || OFF;
    out.sizeFloor = minSize;
    notSet.push('sizeCap');
  }
  if (rb.giveback) out.giveback = Object.assign({}, rb.giveback);
  else { out.giveback = { armAtProfit: OFF, retracePct: 50 }; notSet.push('giveback'); }
  out.tradeLimit = { eval: OFF, funded: OFF };
  out.notSet = notSet;
  out.cloudRulebook = true;
  return out;
}

function cleanStart(raw) {
  if (raw.rulebook) return { raw, changed: false };
  for (const k of ['styleRules', 'styleRulesPending', 'sizeCap', 'sizeFloor', 'giveback']) delete raw[k];
  raw.rulebook = { scalperSame: true, loosenings: [] };
  return { raw, changed: true };
}

function isLooserChange(key, from, to) {
  if (FIELDS[key]) {
    if (to === null && from !== null) return true;
    if (from === null || to === null) return false;
    return styleRules.isLoosening(key, from, to);
  }
  // sizeCap, giveback.armAtProfit, giveback.retracePct: a higher number is looser.
  if (to === null || to === undefined) return from !== null && from !== undefined;
  if (from === null || from === undefined) return false;
  return to > from;
}

function _bad(label, reason) { throw new Error(label + ': ' + reason); }

function _checkInt(label, v, min, max) {
  if (typeof v !== 'number' || !Number.isInteger(v)) _bad(label, 'must be a whole number');
  if (v < min || v > max) _bad(label, 'must be between ' + min + ' and ' + max);
}

// Refuse bad input outright (applyChange would clamp it); runs before any write.
function _checkLots(label, v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) _bad(label, 'must be a number');
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-9) _bad(label, 'must be in steps of 0.01 lot');
  if (v < FOREX_MIN_LOT || v > 100) _bad(label, 'must be between 0.01 and 100');
}

function _validate(p, cloud, market, drawdownUsd) {
  const noClear = () => _bad('Rulebook', 'your own app keeps every rule set');
  if (p.sizeCap !== undefined) {
    if (p.sizeCap === null) { if (!cloud) noClear(); }
    else if (market === 'forex') _checkLots('Max size per trade', p.sizeCap);
    else _checkInt('Max size per trade', p.sizeCap, 1, 100);
  }
  if (p.giveback !== undefined) {
    if (p.giveback === null) { if (!cloud) noClear(); } else {
      _checkInt('Give back from peak', p.giveback.armAtProfit, 10, 100000);
      _checkInt('Give back from peak', p.giveback.retracePct, 10, 100);
    }
  }
  if (p.scalperSame !== undefined && typeof p.scalperSame !== 'boolean') _bad('Scalper same as standard', 'must be true or false');
  for (const style of STYLES) {
    for (const [field, v] of Object.entries(p[style] || {})) {
      const f = FIELDS[field];
      if (!f) _bad(field, 'unknown rule');
      if (v === null) { if (!cloud) noClear(); continue; }
      if (f.unit === 'bool') { if (typeof v !== 'boolean') _bad(f.label, 'must be on or off'); continue; }
      // RB2: money limits grow with the account. 2026-11-19: a forex desk's hold ceiling is the market close.
      _checkInt(f.label, v, f.min, f.unit === 'usd' ? usdMax(f.max, drawdownUsd) : styleRules.fieldMax(field, market));
    }
  }
}

const _clone = (o) => JSON.parse(JSON.stringify(o || {}));

function saveRulebook(raw, payload, opts) {
  const { todayIST, cloud, firm, market, drawdownUsd } = opts || {};
  const nowMs = (opts && opts.nowMs) || Date.now();
  const p = payload || {};
  _validate(p, !!cloud, market === 'forex' ? 'forex' : 'futures', drawdownUsd);
  const before = cloud ? resolveCloudStyles(raw, todayIST) : null;
  let out = _clone(raw);
  out.rulebook = out.rulebook || {};
  if (!Array.isArray(out.rulebook.loosenings)) out.rulebook.loosenings = [];
  const loosened = [];
  const pending = [];
  const log = (style, field, from, to) => {
    const e = { at: nowMs, style, field, from, to };
    loosened.push(e);
    out.rulebook.loosenings.push(e);
  };
  if (typeof p.scalperSame === 'boolean') out.rulebook.scalperSame = p.scalperSame;

  for (const style of STYLES) {
    for (const [field, v] of Object.entries(p[style] || {})) {
      if (cloud) {
        out.styleRules = out.styleRules || {};
        out.styleRules[style] = out.styleRules[style] || {};
        if (v === null) delete out.styleRules[style][field]; else out.styleRules[style][field] = v;
      } else {
        const from = resolveStyles(out, todayIST)[style][field];
        const r = styleRules.applyChange(out, style, field, v, { todayIST, firm });
        const keep = out.rulebook;
        out = r.raw;
        out.rulebook = keep;
        if (!r.appliedNow) {
          log(style, field, from, r.value);
          pending.push({ style, field, value: r.value, effectiveDay: r.effectiveDay });
        }
      }
    }
  }

  for (const [field, v] of [['sizeCap', p.sizeCap], ['giveback', p.giveback]]) {
    if (v === undefined) continue;
    const cur = cloud ? out.rulebook[field] : out[field];
    const from = cur === undefined ? null : cur;
    const loose = field === 'sizeCap'
      ? isLooserChange('sizeCap', from, v)
      : v === null ? from !== null
        : from !== null && (isLooserChange('giveback.armAtProfit', from.armAtProfit, v.armAtProfit)
          || isLooserChange('giveback.retracePct', from.retracePct, v.retracePct));
    if (loose) log(null, field, from, v);
    if (cloud) {
      if (v === null) delete out.rulebook[field]; else out.rulebook[field] = v;
    } else {
      out.rulebook.pending = (out.rulebook.pending || []).filter((e) => e.field !== field);
      if (loose) {
        const e = { style: null, field, value: v, effectiveDay: styleRules.nextDay(todayIST) };
        out.rulebook.pending.push(e);
        pending.push(e);
      } else {
        out[field] = v;
      }
    }
  }
  if (cloud) {
    // Cloud style loosenings are judged on EFFECTIVE values (what the guards will see), so flipping
    // scalperSame or editing a mirrored scalper value is counted the same as editing a number.
    const after = resolveCloudStyles(out, todayIST);
    const mirrored = ((raw || {}).rulebook || {}).scalperSame !== false;
    const mirroredAfter = out.rulebook.scalperSame !== false;
    for (const style of STYLES) {
      if (style === 'scalper' && mirrored && mirroredAfter) continue;
      for (const field of Object.keys(FIELDS)) {
        if (isLooserChange(field, before[style][field], after[style][field])) log(style, field, before[style][field], after[style][field]);
      }
    }
  }
  return { raw: out, loosened, pending };
}

function settleRulebookPending(raw, todayIST) {
  const out = _clone(raw);
  const pend = (out.rulebook && out.rulebook.pending) || [];
  const due = pend.filter((e) => String(e.effectiveDay) <= String(todayIST));
  if (!due.length) return out;
  for (const e of due) out[e.field] = e.value;
  out.rulebook.pending = pend.filter((e) => String(e.effectiveDay) > String(todayIST));
  return out;
}

const _istDay = (at) => new Date(at + 330 * 60000).toISOString().slice(0, 10);

function looseningCounts(loosenings, todayIST) {
  const wk = isoWeekKey(todayIST);
  let week = 0, today = 0;
  for (const l of (Array.isArray(loosenings) ? loosenings : [])) {
    const d = _istDay(l.at);
    if (d === todayIST) today++;
    if (isoWeekKey(d) === wk) week++;
  }
  return { week, today };
}

// The line Jessi's context carries: the counts the pop-up shows, then the latest three loosenings, newest first.
// Empty string when there are none. A null side or an off value (|v| >= 1e8) reads "not set", never a number.
const _LABEL = { sizeCap: 'Max size per trade', giveback: 'Give back from peak' };
function loosenFeedLine(loosenings, todayIST) {
  const list = (Array.isArray(loosenings) ? loosenings : []).filter((l) => l && Number.isFinite(l.at));
  if (!list.length) return '';
  const c = looseningCounts(list, todayIST);
  const side = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) || Math.abs(Number(v)) >= 1e8 ? 'not set' : String(v));
  const lines = ['Rulebook loosenings: ' + c.week + ' this week (' + c.today + ' today).'];
  list.slice().sort((a, b) => b.at - a.at).slice(0, 3).forEach((l) => {
    const label = (FIELDS[l.field] && FIELDS[l.field].label) || _LABEL[l.field] || l.field;
    lines.push('You loosened ' + label + ' ' + side(l.from) + ' -> ' + side(l.to) + ' at ' + new Date(l.at + 330 * 60000).toISOString().slice(11, 16) + ' IST');
  });
  return lines.join('\n');
}

// ── RB2: suggestions from the account's own drawdown (approved by Anoop 2026-11-18, D12 + D13) ──────────────────
// An empty rule stays off (D12); the box shows a suggestion worked out as a percent of THIS account's drawdown (D13),
// never applied by itself. No size hint: the right size depends on the instrument and the stop distance.
const _size = (pack) => Number(pack.accountSize || pack.startBalance) || null;
/** The account's maximum drawdown in dollars, from its firm pack (amount, or amountPct of the account size). */
function drawdownDollars(pack) {
  const d = pack && pack.drawdown;
  if (!d) return null;
  if (Number(d.amount) > 0) return Number(d.amount);
  const pct = Number(d.amountPct), size = _size(pack);
  return pct > 0 && size ? Math.round(size * pct / 100) : null;
}
/** The firm's own daily loss in dollars, or null when the firm has none. */
function firmDailyLossDollars(pack) {
  const l = pack && pack.dailyLoss;
  if (!l) return null;
  if (Number(l.limit) > 0) return Number(l.limit);
  const pct = Number(l.limitPct), size = _size(pack);
  return pct > 0 && size ? Math.round(size * pct / 100) : null;
}
function rulebookHints(pack) {
  const D = drawdownDollars(pack);
  if (!D) return null;
  const firmDay = firmDailyLossDollars(pack);
  const day = Math.round(D * 0.25);
  return {
    drawdown: D,
    dayStopUsd: firmDay && firmDay < day ? { value: firmDay, why: "your firm's daily loss" } : { value: day, why: '25% of your $' + D.toLocaleString('en-US') + ' drawdown' },
    perTradeStopUsd: { value: Math.round(D * 0.05), why: '5% of your $' + D.toLocaleString('en-US') + ' drawdown' },
    givebackArm: { value: Math.round(D * 0.10), why: '10% of your $' + D.toLocaleString('en-US') + ' drawdown' },
  };
}
/** A money rule's upper limit: today's limit, or 50% of the drawdown when that is larger (a 200K account). */
function usdMax(base, drawdownUsd) {
  return Number(drawdownUsd) > 0 ? Math.max(base, Math.round(Number(drawdownUsd) * 0.5)) : base;
}

// ── RB4d: the server's copy of each account's rulebook (Engine RB4, 2026-11-18) ─────────────────────────────────
// The desk saves the active card's rulebook to trader_accounts.rulebook (desk_save_rulebook) as flat style-rules
// fields for the style in force; null = not set. desk_rules returns it, and the server copy wins when they differ.
const _styleInForce = (view) => ((view || {}).tradingMode === 'scalper' ? 'scalper' : 'standard');
/** The flat rulebook the server stores: every style-rules field for the style in force, null when not set. */
function flatRulebook(view) {
  const styles = resolveCloudStyles(view || {}, '9999-12-31');
  const s = styles[_styleInForce(view)] || {};
  const out = {};
  for (const k of Object.keys(FIELDS)) out[k] = s[k] === undefined || s[k] === null ? null : s[k];
  return out;
}
/** Write the server's copy into the card when it differs. Returns { view, changed }; no server copy = unchanged. */
function applyServerRulebook(view, server) {
  if (!server || typeof server !== 'object' || Array.isArray(server)) return { view, changed: false };
  const mine = flatRulebook(view);
  const theirs = {};
  for (const k of Object.keys(FIELDS)) theirs[k] = server[k] === undefined || server[k] === '' ? null : server[k];
  // R8 (2026-11-24): a desk-only field the server row does not carry stays as the desk has it. The web app's My rules
  // saves the whole rulebook without them, and every 60 s poll then deleted the desk's own value.
  for (const k of DESK_ONLY) if (server[k] === undefined) theirs[k] = mine[k] === undefined ? null : mine[k];
  // A rule's off value is the same as not set (lossesInARow 0, breakAfterLossOnly false): comparing them as different
  // made every poll adopt and rewrite the same rulebook ("the server copy was adopted for 1 card(s)" each minute).
  const same = (k) => { const off = FIELDS[k].unit === 'bool' ? false : FIELDS[k].offValue; const n = (v) => (v === null || v === undefined || (off !== undefined && v === off) ? null : v); return n(mine[k]) === n(theirs[k]); };
  // N4c: the server rulebook's size cap (a rule set in My rules) is the desk's size cap too.
  const hasCap = Object.prototype.hasOwnProperty.call(server, 'sizeCap');
  const cap = hasCap && typeof server.sizeCap === 'number' && server.sizeCap > 0 ? server.sizeCap : null;
  const capChanged = hasCap && ((view.rulebook || {}).sizeCap === undefined ? null : (view.rulebook || {}).sizeCap) !== cap;
  if (Object.keys(FIELDS).every(same) && !capChanged) return { view, changed: false };
  const out = _clone(view);
  if (capChanged) { out.rulebook = Object.assign({}, out.rulebook); if (cap === null) delete out.rulebook.sizeCap; else out.rulebook.sizeCap = cap; }
  // N4c: one set per account; the server copy always lands in the Standard row, which Scalper mirrors.
  const style = 'standard';
  out.styleRules = out.styleRules || {};
  out.styleRules[style] = Object.assign({}, out.styleRules[style]);
  for (const k of Object.keys(FIELDS)) {
    if (theirs[k] === null) delete out.styleRules[style][k]; else out.styleRules[style][k] = theirs[k];
  }
  return { view: out, changed: true };
}

// N4c (2026-11-24): the only rules a cloud desk still keeps itself; every other rule is the server's (My rules).
// Trades per session left this list with the first hand-over (2026-11-24): the harness judges it (Asia / London /
// New York, New York time) and it is set in My rules. Kept here, a rule removed in My rules stayed on the desk and
// was sent back to the server.
const DESK_ONLY = Object.freeze(['breakAfterLossOnly']);
/** What a cloud desk sends to the server: its desk-only fields, never the rules the trader sets in My rules. */
function deskOnlyRulebook(view) { const f = flatRulebook(view); const out = {}; for (const k of DESK_ONLY) out[k] = f[k] === undefined ? null : f[k]; return out; }
/** A cloud Rulebook save, reduced to the desk-only fields (the server rules are edited in My rules). */
function deskOnlyPayload(p) {
  const s = (p && p.standard) || {}, out = { standard: {} };
  for (const k of DESK_ONLY) if (Object.prototype.hasOwnProperty.call(s, k)) out.standard[k] = s[k];
  return out;
}
/**
 * N4c: every card reads its rulebook from the server (desk_rules rows, one per account), not only the active one.
 * file = the raw per-card rules.json; slots = config.acctSlots; rows = desk_rules rows; skip = a card id not to
 * touch (the active card within 90 s of a save on this desk). -> { file, changed: [card ids] }. Pure.
 */
function adoptServerRulebooks(file, slots, rows, skip) {
  let f = file || {};
  const changed = [];
  for (const s of Array.isArray(slots) ? slots : []) {
    if (!s || s.retired || !s.id || !s.brokerAccount || s.id === skip) continue;
    const row = (Array.isArray(rows) ? rows : []).find((r) => r && r.account === s.brokerAccount);
    if (!row || !row.rulebook || typeof row.rulebook !== 'object' || Array.isArray(row.rulebook)) continue;
    const r = applyServerRulebook(toCardView(f, s.id), row.rulebook);
    if (r.changed) { f = fromCardView(f, s.id, r.view); changed.push(s.id); }
  }
  return { file: f, changed };
}

// ── RB1: one rulebook per account card on a cloud desk (approved by Anoop 2026-11-18) ───────────────────────────
// A 50K and a 150K card must not share a day stop. rules.json keeps every card's rulebook under `rulebooks`
// ({ <cardId>: { rulebook, styleRules, styleRulesPending } }) and a top-level `rulebook: { perCard: true }` marker
// (which also keeps cleanStart a no-op). Reads see a VIEW: the active card's three keys at the top, as the single
// rulebook always looked, so every existing reader and saveRulebook work unchanged and per card. Saves file the view
// back under the card. Futures and forex desks alike; the owner's desktop app never calls these.
const CARD_KEYS = ['rulebook', 'styleRules', 'styleRulesPending'];
const cardKey = (id) => (id ? String(id) : 'default');
const isPerCardFile = (f) => !!(f && f.rulebook && f.rulebook.perCard === true);

/** The active card's rulebook at the top level; other cards hidden. A legacy (single) file is returned unchanged. */
function toCardView(file, cardId) {
  const f = file || {};
  if (!isPerCardFile(f)) return f;
  const card = (f.rulebooks || {})[cardKey(cardId)] || {};
  const out = Object.assign({}, f);
  delete out.rulebooks;
  out.rulebook = card.rulebook ? _clone(card.rulebook) : { scalperSame: true, loosenings: [] }; // D12: a new card starts empty
  if (card.styleRules) out.styleRules = _clone(card.styleRules); else delete out.styleRules;
  if (card.styleRulesPending) out.styleRulesPending = _clone(card.styleRulesPending); else delete out.styleRulesPending;
  return out;
}

/** The file to write after saving `view` for `cardId`. A view that already holds every card (a raw read-modify-write) is written as it is. */
function fromCardView(file, cardId, view) {
  if (isPerCardFile(view)) return view;
  const v = view || {};
  const books = Object.assign({}, isPerCardFile(file) ? file.rulebooks : {});
  books[cardKey(cardId)] = {
    rulebook: v.rulebook ? _clone(v.rulebook) : { scalperSame: true, loosenings: [] },
    styleRules: v.styleRules ? _clone(v.styleRules) : {},
    styleRulesPending: Array.isArray(v.styleRulesPending) ? _clone(v.styleRulesPending) : [],
  };
  const out = Object.assign({}, v);
  for (const k of CARD_KEYS) delete out[k];
  out.rulebook = { perCard: true };
  out.rulebooks = books;
  return out;
}

/** One-time move of a legacy single rulebook to the active card. */
function migrateToCards(file, activeCardId) {
  if (!file || isPerCardFile(file)) return { file, changed: false };
  return { file: fromCardView({}, activeCardId, file), changed: true };
}

function markSeen(raw, nowMs) {
  const out = Object.assign({}, raw);
  out.rulebook = Object.assign({}, out.rulebook);
  if (!out.rulebook.seenAt) out.rulebook.seenAt = nowMs;
  return out;
}

// ── Showing a rule (Task 4) ──
// A display site names a rules key (perTradeMaxLoss, cooldownMinutes, dayStop.eval, the desk day plan's maxTrades);
// rules.notSet names rulebook rows. This one map joins them, so an unset rule reads "not set" in either form. The
// page has a copy (window.PPLimitText in renderer/.../defaults.js); test/rulebook-display-sweep.test.js keeps the two equal.
const ROW_OF = Object.freeze({
  sizeCap: 'sizeCap', tradesPerSession: 'tradesPerSession', tradesPerDay: 'tradesPerDay', maxTrades: 'tradesPerDay',
  perTradeMaxLoss: 'perTradeStopUsd', maxHoldSeconds: 'maxHoldMinutes', cooldownMinutes: 'breakMinutes',
  dayStop: 'dayStopUsd', 'dayStop.eval': 'dayStopUsd', 'dayStop.funded': 'dayStopUsd',
  dailyLossTiers: 'dayStopUsd', 'dailyLossTiers.hard': 'dayStopUsd', 'dailyLossTiers.red': 'dayStopUsd', 'dailyLossTiers.yellow': 'dayStopUsd',
  giveback: 'giveback', 'giveback.armAtProfit': 'giveback', armAtProfit: 'giveback',
});
// What an agent's context says instead of a number (Prompt/LLM convention, CLAUDE.md).
const NOT_SET_FOR_AGENT = 'not set by the trader (do not quote a number for it)';
const _at = (o, key) => String(key).split('.').reduce((v, k) => (v == null ? v : v[k]), o);

// True when the rule is unset (its row is in notSet; an unset size cap may hold the firm's maximum and an unset break
// holds 0, so only notSet can tell) or holds an off value no check can reach (|v| >= 1e8, Infinity; tiers are negative).
function isNotSet(rules, key) {
  const r = rules || {};
  const ns = Array.isArray(r.notSet) ? r.notSet : [];
  if (ns.indexOf(ROW_OF[key] || key) !== -1 || ns.indexOf(key) !== -1) return true;
  const v = _at(r, key);
  return v != null && v !== '' && Math.abs(Number(v)) >= 1e8;
}

// The words for one rule: notSetText ('not set' by default) when unset, else fmt(value) or String(value).
// The owner app has no notSet and its numbers are under 1e8, so its text is exactly what it was.
function limitText(rules, key, fmt, notSetText) {
  if (isNotSet(rules, key)) return notSetText != null ? notSetText : 'not set';
  const v = _at(rules || {}, key);
  return fmt ? fmt(v) : String(v);
}

// A copy of the rules for an agent's context with every unset rule replaced by NOT_SET_FOR_AGENT. Returns the same
// object when nothing is unset, so the owner app's context is byte-identical.
function rulesForAgent(rules) {
  const r = rules || {};
  const swaps = [];
  ['sizeCap', 'tradesPerSession', 'tradesPerDay', 'perTradeMaxLoss', 'maxHoldSeconds', 'cooldownMinutes'].forEach((k) => {
    if (k in r && isNotSet(r, k)) swaps.push([k]);
  });
  if (r.dailyLossTiers && isNotSet(r, 'dailyLossTiers.hard')) swaps.push(['dailyLossTiers']);
  [['dayStop', 'eval'], ['dayStop', 'funded'], ['giveback', 'armAtProfit'], ['tradeLimit', 'eval'], ['tradeLimit', 'funded']].forEach((p) => {
    if (r[p[0]] && typeof r[p[0]] === 'object' && p[1] in r[p[0]] && isNotSet(r, p.join('.'))) swaps.push(p);
  });
  if (!swaps.length) return rules;
  const out = Object.assign({}, r);
  swaps.forEach((p) => {
    if (p.length === 1) out[p[0]] = NOT_SET_FOR_AGENT;
    else out[p[0]] = Object.assign({}, out[p[0]], { [p[1]]: NOT_SET_FOR_AGENT });
  });
  return out;
}

module.exports = { DESK_ONLY, deskOnlyRulebook, deskOnlyPayload, adoptServerRulebooks, flatRulebook, applyServerRulebook, drawdownDollars, rulebookHints, usdMax, toCardView, fromCardView, migrateToCards, OFF, CLOUD_STYLE_DEFAULTS, resolveCloudStyles, applyUnsetOff, cleanStart, isLooserChange, saveRulebook, settleRulebookPending, looseningCounts, loosenFeedLine, markSeen,
  ROW_OF, NOT_SET_FOR_AGENT, isNotSet, limitText, rulesForAgent, dayStopTiers };
