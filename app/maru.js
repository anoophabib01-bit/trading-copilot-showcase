'use strict';
// ── Maru, the support agent, on the desk (one brain, Phase H, 2026-11-26) ────────────────────────────────────────────
// The harness's stage reader (Phase E: supabase/functions/_shared/harness/stage.js on feat/one-brain-e) reads where the
// trader is in the cycle of market emotions from ALL their accounts, and writes one stage line at a time (code 'stage',
// level 'info', trade_id 'stage:<day>:<key>', text 'Maru · <stage name>: <facts>. <step>'). The desk shows it as Maru's
// own bubble beside the AI assistant, with a one-tap "Not me" (saved as a 'stage_fix' moment; the reader then never says
// that stage again that day, and never argues). Two voices, one record: the AI assistant gives the facts about the
// account, Maru names the stage and offers one small step; in the spiral zone Maru speaks first, in the fewest words.
//
// Support, not therapy. When the trader writes about harming themselves or not coping, both agents stop talking about
// trading and the chat shows the fixed safety message (never AI-worded). Same message and same phrase list as the web
// page (website/admin-src/app/maru.js on feat/one-brain-e); test/maru.test.js pins them word for word. Pure: no I/O.

const SAFETY_MESSAGE = 'It sounds like things are really heavy right now, and that matters more than any trade. Trading can wait. ' +
  'If you are thinking about harming yourself or feel you cannot cope, please talk to someone now. In India: Tele-MANAS 14416 (free, 24 hours) ' +
  'or iCall +91 91529 87821. Anywhere else: findahelpline.com lists free, confidential lines in your country. ' +
  'If you are in danger right now, call your local emergency number.';

// Matched on lower-case text with curly apostrophes and missing apostrophes evened out. Erring towards showing the
// message: a false alarm costs a moment, a miss can cost far more.
const HELP = [
  /\bkill(ing)? my ?self\b/, /\bend(ing)? (it all|my life|everything)\b/, /\bsuicid(e|al)\b/, /\btake my (own )?life\b/,
  /\b(want|wanna|going) to die\b/, /\bdon'?t want to (live|be here|be alive)\b/, /\bno (reason|point) (to|in) (live|living|go on)\b/,
  /\bbetter off (dead|without me)\b/, /\b(hurt|harm|cut)(ing)? my ?self\b/, /\bself[- ]?harm/, /\bcan'?t go on\b/, /\bcannot go on\b/,
  /\bcan'?t cope\b/, /\bcannot cope\b/, /\bnot coping\b/, /\bgive up on (life|living)\b/,
];
/** True when the text is about harming oneself or not coping. */
function needsHelp(text) {
  const t = String(text || '').toLowerCase().replace(/[‘’`]/g, "'").replace(/\bcant\b/g, "can't").replace(/\bdont\b/g, "don't");
  return HELP.some((re) => re.test(t));
}

// The harness's zones (stage.js ZONES). "depression" is said as "the low".
const ZONES = Object.freeze({
  rising: ['optimism', 'excitement'], peak: ['thrill', 'euphoria'], slipping: ['anxiety', 'denial', 'fear'],
  spiral: ['desperation', 'panic'], bottom: ['capitulation', 'despondency', 'low'], return: ['hope', 'relief'],
});
const STAGE_KEYS = Object.values(ZONES).flat();
const zoneOf = (key) => Object.keys(ZONES).find((z) => ZONES[z].includes(key)) || null;
/** The stage key of a stage line's trade_id ('stage:<day>:<key>'), or null. */
function stageKeyOf(tradeId) {
  const p = String(tradeId || '').split(':');
  return p[0] === 'stage' && STAGE_KEYS.includes(p[2]) ? p[2] : null;
}
const isStage = (l) => !!(l && l.code === 'stage' && stageKeyOf(l.trade_id));
/** The words in Maru's bubble: the line without its "Maru · " prefix (the bubble carries the name). */
function maruText(text) { const t = String(text || '').replace(/^Maru · /, ''); return t.charAt(0).toUpperCase() + t.slice(1); }

const NOTED = 'Noted. Maru will not say that again today.';

// Re-wording on Pro and Elite (CLAUDE.md "Prompt/LLM changes"): no rule number in it; the numbers live in the facts.
const MARU_PERSONA = 'You are Maru, the support agent on a trader\'s desk, beside the AI assistant. You are support, not therapy. '
  + 'You are given one support line: the stage the trader seems to be in, the facts behind it, and one small step. '
  + 'Say it again in your own calm, kind, plain words. Use only the facts given. Never add a number, a fact, a forecast or a reason. '
  + 'Keep its one small step. Never tell the trader what or when to trade. Never diagnose or name a condition. No headings, no lists. '
  + 'If you cannot say it better, return the line unchanged.';
function maruPrompt(fixed) {
  return 'Say this support line again in at most 2 short lines. Keep the stage, its facts and its one small step.\n\n' + fixed;
}

/**
 * One brain, Phase I (2026-11-26): true while both agents stay quiet today. local = the desk's own mark ({ day }) when it
 * showed the safety message itself; moments = the trader's moments read through the bridge (desk_moments), where the web
 * page's mark (kind 'safety') lands too; day = the desk's trading day. A new trading day speaks again.
 *
 * dayOf (ms -> 'YYYY-MM-DD', the desk's own trading-day clock) closes an edge window found on 26 Nov: the desk and the
 * web page roll the trading day about an hour apart, so the page can write a mark whose stored `day` column is already
 * the next key while this desk is still inside today. Matching the column alone missed it and the desk kept talking.
 * So a mark counts when EITHER its own timestamp, read through this desk's clock, or its stored column lands on today.
 * Wider on purpose: for a safety message, quiet an hour too long is cheap and a miss is not. Same rule as the page
 * (website/admin-src/app/app.js maruFixes). Older rows carry no `at`; they fall back to the column, as before.
 */
function quietToday({ local, moments, day, dayOf }) {
  const d = String(day || '').slice(0, 10);
  if (local && String(local.day || '').slice(0, 10) === d) return true;
  const onToday = (m) => {
    if (String(m.day || '').slice(0, 10) === d) return true;
    if (!m.at || typeof dayOf !== 'function') return false;
    const t = Date.parse(m.at);
    if (!Number.isFinite(t)) return false;
    try { return String(dayOf(t) || '').slice(0, 10) === d; } catch (_) { return false; }
  };
  return Array.isArray(moments) && moments.some((m) => m && m.kind === 'safety' && onToday(m));
}

module.exports = { quietToday, SAFETY_MESSAGE, HELP, needsHelp, ZONES, zoneOf, stageKeyOf, isStage, maruText, NOTED, MARU_PERSONA, maruPrompt };
