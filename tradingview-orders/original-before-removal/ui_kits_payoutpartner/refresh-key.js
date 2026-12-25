// When is the full desk state worth downloading again? (2026-11-20)
//
// The desk's state (/api/pp-state) is large — 159 KB on a desk with a few months of history, 71% of it the trade
// journal — and it grows with every trade a customer makes. The screen re-reads it whenever the broker message
// says the account moved. The code that decided "moved" was:
//
//     [m.balance, m.dayPnl, m.tradesToday].join('|')
//
// Two of those three fields are never sent in the broker message, so the key was really just dayPnl — and dayPnl
// is TOTAL P&L, open position included, which moves on every poll while a trade is open. Measured live on
// 2026-11-20 against the real broker stream: 6 messages in a minute, 6 full-state reloads. So for the whole of
// every held trade the screen re-downloaded and re-parsed the entire state, journal and all, every poll — the
// exact thing the comment above that line said it was avoiding.
//
// THE RULE NOW: reload the state only when something that the state is BUILT FROM has changed —
//   · a trade closed or a partial was taken  (realised P&L)
//   · the trade count moved
//   · the feed dropped or came back
// The numbers that move every tick during a trade (open P&L, the live balance) do not need the state at all: the
// screen applies them straight from the broker message (live-ws.js), which already carries them.
//
// Realised P&L is rounded to the cent so float noise cannot bring the reload storm back. Measured on the same live
// stream it never moved while the position was held, so this is belt-and-braces, not a guess.
(function (root) {
  'use strict';

  function cents(x) {
    return typeof x === 'number' && isFinite(x) ? Math.round(x * 100) / 100 : '';
  }

  // The key for one broker message. Equal keys mean the state has nothing new to say.
  function stateKey(m) {
    m = m || {};
    return [m.connected === false ? 'off' : 'on', m.tradeCount == null ? '' : m.tradeCount, cents(m.dayPnlRealized)].join('|');
  }

  var api = { stateKey: stateKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPRefreshKey = api;
}(typeof window !== 'undefined' ? window : globalThis));
