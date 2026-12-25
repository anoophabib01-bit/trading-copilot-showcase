'use strict';
// Send the trade journal only when it changed (2026-11-20, step 4 of the post-soak plan).
//
// The journal is the biggest thing a desk serves: 113 KB of a 159 KB state on a desk with a few months of
// history, 71% of every /api/pp-state response, and it grows by one row per trade for as long as the customer
// trades. Yet it only changes when a trade closes or a trade is edited, while the state is re-read far more often
// than that — on a close, a partial, a reconnect, a day record update, an account switch.
//
// So the state carries a `journalVersion`: a hash of the journal's actual content. A screen that already holds
// that version says so with `?have=<version>`, and gets the state WITHOUT the journal, plus
// `journalUnchanged: true` so it knows to keep the copy it has rather than wipe it.
//
// Why a content hash and not "the newest trade's time": a mistake or playbook tag can be edited on an old trade,
// and an account switch swaps the whole journal. Any of those changes the hash, so the full journal goes out
// again without a special case for each.
//
// Backward compatible by construction: a reader that does not send `have` — the screen's first load, the web
// app, the overnight recorders — gets exactly the response it always got.
const crypto = require('crypto');

function journalVersion(rows) {
  return crypto.createHash('sha1').update(JSON.stringify(Array.isArray(rows) ? rows : [])).digest('hex').slice(0, 16);
}

// Stamps the version on a freshly built state and, when the caller already holds it, drops the journal.
// Mutates and returns `state` (it is built new for every request, so nothing else holds it).
function applyJournalDelta(state, have) {
  if (!state || !Array.isArray(state.journalTrades)) return state;
  const v = journalVersion(state.journalTrades);
  state.journalVersion = v;
  // Only when there is something to save: an EMPTY journal is two bytes, and dropping it adds the 24-byte flag, so
  // a desk with no trades yet would get a reply 5 bytes LARGER (seen live on a fresh desk, 2026-11-20).
  if (typeof have === 'string' && have && have === v && state.journalTrades.length > 0) {
    delete state.journalTrades;
    state.journalUnchanged = true;
  }
  return state;
}

module.exports = { journalVersion, applyJournalDelta };
