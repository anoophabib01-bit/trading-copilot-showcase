'use strict';
// ── Coaching meter (JI4, 2026-11-20) ─────────────────────────────────────────
// Jessi included: a Pro or Elite cloud desk gets coaching without the trader's
// own AI key, inside a monthly allowance the founder sets. The allowance is
// stored in billed tokens (supabase/functions/_shared/ai-allowance.js); nobody
// budgets in tokens, so the trader is shown REPLIES left.
//
// A reply's cost is measured on this desk: the allowance is read after each
// coached turn, and the difference is what that turn cost (every model call in
// it, tools included). Until the desk has measured its own, a cautious default
// is used, so the first number shown is an under-promise.
//
// Pure. The server owns the reads; the new desk shows `view().text` beside the
// chat title.
//
// Stage 1 (2026-11-29): every line below reaches a cloud trader only (the
// allowance is read only when CLOUD_DESK is set, see server.js `coach`), so it
// names Jessi and "AI replies", never coaching.

const DEFAULT_PER_REPLY = 6000;   // billed tokens; lean turns measure well under this
const LOW_SHARE = 0.2;            // one line when a fifth of the month is left
const SMOOTHING = 0.3;
const MAX_ONE_TURN = 400000;      // a diff larger than this is a missed read, not one turn

/** A desk's running average cost of one coached reply. `state` is { avg, n } or null. */
function measure(state, usedBefore, usedAfter) {
  const s = state && Number.isFinite(state.avg) ? state : { avg: DEFAULT_PER_REPLY, n: 0 };
  const cost = Number(usedAfter) - Number(usedBefore);
  if (!Number.isFinite(cost) || cost <= 0 || cost > MAX_ONE_TURN) return s;
  return { avg: s.n === 0 ? cost : Math.round(s.avg * (1 - SMOOTHING) + cost * SMOOTHING), n: s.n + 1 };
}

/** What the trader sees. `allowance` is the cloud's { live, tier, limit, used, left } or null.
 *  `cap` (optional) is the most replies already shown this month: the number never goes back up past it.
 *  S2 (2026-11-29): the per-reply cost is never taken below the cautious default. Dividing by a measured
 *  cheap turn made the line jump 803 -> 1,300 -> 1,100 on habib22's desk; the default is the floor. */
function view(allowance, state, cap) {
  const a = allowance || {};
  const limit = Number(a.limit), left = Number(a.left);
  if (!allowance || a.live !== true || !(limit > 0) || !Number.isFinite(left)) return { included: false, level: 'none', replies: 0, text: '' };
  if (left <= 0) return { included: true, level: 'out', replies: 0, text: 'AI replies reset on the 1st.' }; // stage 1 (2026-11-29): no own-key path on a cloud desk, the only place this line is shown
  const avg = Math.max(DEFAULT_PER_REPLY, state && state.avg > 0 ? state.avg : 0);
  let replies = Math.max(1, Math.floor(left / avg));
  if (cap > 0 && replies > cap) replies = cap;
  return { included: true, level: left / limit <= LOW_SHARE ? 'low' : 'ok', replies,
    text: 'Jessi: about ' + replies.toLocaleString('en-US') + (replies === 1 ? ' reply' : ' replies') + ' left this month' };
}

/** May the relay be asked right now? Only a live plan with coaching and tokens left. */
function hasRoom(allowance) {
  const v = view(allowance, null);
  return v.included && v.level !== 'out';
}

/** The one line said when the month first runs low, or null. `toldMonth` is the month it was last said in. */
function lowNotice(v, month, toldMonth) {
  if (!v || v.level !== 'low' || !month || month === toldMonth) return null;
  return 'About ' + v.replies.toLocaleString('en-US') + ' AI ' + (v.replies === 1 ? 'reply' : 'replies') + ' left this month. They reset on the 1st.';
}

module.exports = { DEFAULT_PER_REPLY, LOW_SHARE, measure, view, hasRoom, lowNotice };
