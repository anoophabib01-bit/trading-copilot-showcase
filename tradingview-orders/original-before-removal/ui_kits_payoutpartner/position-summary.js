// Every open position, not just the first (2026-11-20, step 8 of the post-soak plan).
//
// TWO BUGS, found together on the live futures desk with MNQ 2 lots and MGC 4 lots open:
//
// 1. THE TRADE CARD READ ONLY positions[0]. Its size row, its no-stop row and its title all looked at whichever
//    position happened to be listed first. On the live desk that was MNQ at 2 lots, while MGC held 4 — so the
//    card would judge size on 2 when the largest position was 4, and say "stop set" if MNQ had one and MGC did
//    not. Enforcement was never affected: the server's oversize guard folds every position and acts on the
//    largest net one (oversize-guard.js). This is the screen catching up with it, using the SAME rule — largest
//    position for size — so the card and the guard cannot disagree about which position is too big.
//
// 2. ON NINJATRADER THE CARD COULD NOT READ ENTRY OR OPEN P&L AT ALL. live-ws.js looked up the row fields
//    'Avg fill price' and 'Unrealized PnL' — the TradingView panel's names. NinjaTrader's rows say
//    'Avg Fill Price' and 'Unrealized P&L' (nt8-tool-adapter.js). Neither lookup ever matched on the default
//    platform, so both came back NaN, and the card's fallback entry printed as 0. Fields are now matched by
//    their letters alone, so either spelling — and any future one that differs only in case or punctuation —
//    reads the same.
//
// With several positions one entry price means nothing, so `avg` is given only for a single position; open P&L
// is the SUM, and only when every row reports it (a partial sum would understate the risk being carried).
(function (root) {
  'use strict';

  function num(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/−/g, '-').replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : null;
  }
  function norm(k) { return String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  // A row's field by its letters alone: 'Avg Fill Price', 'Avg fill price' and 'avg_fill_price' are one field.
  function field(row, wanted) {
    if (!row || typeof row !== 'object') return undefined;
    for (var k in row) if (Object.prototype.hasOwnProperty.call(row, k) && wanted.indexOf(norm(k)) >= 0) return row[k];
    return undefined;
  }
  var AVG = ['avgfillprice', 'avgprice'];
  var UPNL = ['unrealizedpnl', 'unrealizedpl', 'unrealized'];

  // The server's protection-state positions ({symbol, side, size, hasStop, holdSec}) as one summary the card's
  // rules can read. null when nothing is open.
  function summarize(positions) {
    var open = (Array.isArray(positions) ? positions : []).filter(function (p) { return p && Number(p.size) > 0; });
    if (!open.length) return null;
    var largest = open.reduce(function (a, b) { return Number(b.size) > Number(a.size) ? b : a; });
    var anyMissing = open.some(function (p) { return p.hasStop === false; });
    var allSet = open.every(function (p) { return p.hasStop === true; });
    var bare = open.filter(function (p) { return p.hasStop === false; });
    return {
      count: open.length,
      positions: open,
      largest: largest,
      size: Number(largest.size),
      // false if ANY position has no stop; true only if EVERY one has; null when some are unknown and none missing.
      hasStop: anyMissing ? false : (allSet ? true : null),
      holdSec: Math.max.apply(null, open.map(function (p) { return p.holdSec || 0; })),     // the oldest position
      noStopHoldSec: bare.length ? Math.max.apply(null, bare.map(function (p) { return p.holdSec || 0; })) : 0,
    };
  }

  // The card's title. One position reads as before; several are named, largest first.
  function cardTitle(sum, rootOf) {
    if (!sum) return null;
    var name = function (p) { return (rootOf ? rootOf(p.symbol) : String(p.symbol || '')); };
    if (sum.count === 1) { var p = sum.largest; return 'TRADE · ' + String(p.side || '').toUpperCase() + ' ' + p.size + ' ' + name(p); }
    var byPos = sum.positions.slice().sort(function (a, b) { return Number(b.size) - Number(a.size); });
    return 'TRADE · ' + sum.count + ' POSITIONS · ' + byPos.map(function (p) { return name(p) + ' ' + String(p.side || '').toUpperCase() + ' ' + p.size; }).join(', ');
  }

  // The broker message's position rows as the entry and open P&L the card fills in. null when nothing is open.
  function fromRows(rows) {
    var open = (Array.isArray(rows) ? rows : []).filter(function (r) { return r && typeof r === 'object'; });
    if (!open.length) return null;
    var upnls = open.map(function (r) { return num(field(r, UPNL)); });
    var known = upnls.every(function (x) { return x !== null; });
    return {
      count: open.length,
      avg: open.length === 1 ? num(field(open[0], AVG)) : null,
      upnl: known ? Math.round(upnls.reduce(function (a, b) { return a + b; }, 0) * 100) / 100 : null,
    };
  }

  var api = { summarize: summarize, cardTitle: cardTitle, fromRows: fromRows, field: field };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPPositionSummary = api;
}(typeof window !== 'undefined' ? window : globalThis));
