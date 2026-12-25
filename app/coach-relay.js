'use strict';
// ── Included coaching on a cloud desk: the allowance, read and remembered (JI4) ──
// The cloud holds the truth (public.desk_ai_allowance, through the bridge). This
// keeps the last read, turns it into what the trader sees (coach-meter.js), and
// answers the one question the server asks before every chat turn: may the relay
// be asked right now?
//
// It fails closed and quiet: until a read succeeds there is no included coaching,
// so a desk whose bridge or plan cannot answer behaves exactly as it did before
// (the trader's own key, or the no-AI answers). A read that fails keeps the last
// good one, so one dropped request does not switch the coach off mid-session.

const meter = require('./coach-meter');

/**
 * create({ readAllowance, onView, onLow })
 *   readAllowance()  -> Promise of { live, tier, month, limit, used, left } or null
 *   onView(view)     called when what the trader sees changes
 *   onLow(text)      called once a month, when a fifth of the allowance is left
 */
function create({ readAllowance, onView, onLow }) {
  let allowance = null, measured = null, toldMonth = null, shown = '', busy = null;
  // S2: the most replies shown for this month and limit, so the line only goes down (or stays) until the
  // 1st or until the founder raises the allowance.
  let ceiling = null;
  const capFor = (a) => (ceiling && a && ceiling.month === a.month && ceiling.limit === Number(a.limit) ? ceiling.replies : 0);
  const current = () => meter.view(allowance, measured, capFor(allowance));

  async function read(afterTurn) {
    let a = null;
    try { a = await readAllowance(); } catch (e) { a = null; }
    if (!a || typeof a !== 'object' || !Number.isFinite(Number(a.limit))) return current(); // keep the last good read
    // After a coached turn, the difference from the last read is what that turn cost.
    if (afterTurn && allowance && allowance.month === a.month) measured = meter.measure(measured, allowance.used, a.used);
    allowance = a;
    const v = current(), key = v.level + '|' + v.text;
    if (v.included && v.replies > 0) ceiling = { month: a.month, limit: Number(a.limit), replies: v.replies };
    if (key !== shown) { shown = key; try { onView && onView(v); } catch (e) { /* a view that cannot be sent is not worth a crash */ } }
    const low = meter.lowNotice(v, a.month, toldMonth);
    if (low) { toldMonth = a.month; try { onLow && onLow(low); } catch (e) { /* same */ } }
    return v;
  }

  return {
    /** Read the allowance now. Reads never overlap: a second call while one is running gets the same result. */
    refresh(opts) {
      if (busy) return busy;
      busy = read(!!(opts && opts.afterTurn)).finally(() => { busy = null; });
      return busy;
    },
    /** May the relay be asked? Only after a successful read of a live plan with coaching and tokens left. */
    on() { return meter.hasRoom(allowance); },
    view: current,
  };
}

module.exports = { create };
