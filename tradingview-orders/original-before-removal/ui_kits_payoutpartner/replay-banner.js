// "Replay" banner (2026-11-18). Anoop opened the soak's futures replay desk and took it for his real account: it
// showed his firm, his account ending and a believable balance, and the only clue was a small "REPLAY · NOT LIVE"
// beside the clock. A desk started with PP_REPLAY=1 (soak.mjs, forex-check.mjs) now says so in the Status Rail and
// in the page title. The flag reaches the page only as /api/pp-state's `replay: true`, which a live desk never sends,
// so on the owner's app and every customer desk replayNotice() is null and nothing here changes the page.
(function (root) {
  var DAY = /^\d{4}-\d{2}-\d{2}$/;

  // snap = /api/pp-state. Null unless it is a replay.
  function replayNotice(snap) {
    if (!snap || snap.replay !== true) return null;
    var day = typeof snap.replayDay === 'string' && DAY.test(snap.replayDay) ? snap.replayDay : null;
    return { head: day ? 'Replay of ' + day : 'Replay', body: 'test data, not your live account', titlePrefix: 'REPLAY ' + (day ? day + ' · ' : '· ') };
  }

  // The server rewrites the page's <title> with this before sending it, so the tab says REPLAY before any script runs.
  function replayTitle(html, snap) {
    var n = replayNotice(snap);
    if (!n) return html;
    return String(html).replace(/<title>([^<]*)<\/title>/i, function (m, t) { return '<title>' + n.titlePrefix + t + '</title>'; });
  }

  root.PPReplayNotice = replayNotice;
  if (typeof module !== 'undefined' && module.exports) module.exports = { replayNotice: replayNotice, replayTitle: replayTitle };
})(typeof window !== 'undefined' ? window : globalThis);
