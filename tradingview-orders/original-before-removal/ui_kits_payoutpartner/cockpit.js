// ── Trade Cockpit (2026-11-04) ───────────────────────────────────────────────
// The numbers behind the Strip while a position is open: P&L from entry and the
// live price, dollars at risk, a stop-to-target ruler, the Pattern 5 five-minute
// ring, size against the cap and the day stop room left if the stop is hit.
// Pure; no reads. With no stop the ruler shows where the day stop would be hit
// at this size, since that is the only limit left. Warn-only.
(function (root) {
  'use strict';
  var POINT = { MNQ: 2, NQ: 20, MES: 5, ES: 50, M2K: 5, RTY: 50, MYM: 0.5, YM: 5, MGC: 10, GC: 100, MCL: 100, CL: 1000 }; // F2: futures point values, forex instruments replace them
  var RING_SEC = 300;
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  function rootOf(sym) {
    var s = String(sym || '').toUpperCase().replace(/1!$/, '').split(/[\s:]/).pop();
    var m = s.match(/^([A-Z0-9]+?)[FGHJKMNQUVXZ]\d{1,2}$/);
    return m ? m[1] : s;
  }
  function cockpitView(c) {
    var dir = String(c.side || '').toUpperCase() === 'SHORT' ? -1 : 1;
    var size = Math.abs(Number(c.size) || 0), pv = POINT[rootOf(c.symbol)] || null;
    var entry = Number(c.entry) || null, price = c.price != null && isFinite(c.price) ? Number(c.price) : null;
    var pts = entry && price != null ? r2((price - entry) * dir) : null;
    var pnl = pts != null && pv ? r2(pts * pv * size) : (c.openPnl != null && isFinite(c.openPnl) ? Number(c.openPnl) : null);
    var stop = c.stop != null && isFinite(c.stop) ? Number(c.stop) : null;
    var riskUsd = stop != null && entry && pv ? r2(Math.abs(entry - stop) * pv * size) : null;
    var room = c.dayStopRoom != null ? Number(c.dayStopRoom) : null;
    // The adverse end of the ruler: the real stop, or where the day stop is hit at this size.
    var ruler = { stop: stop, stopKind: stop != null ? 'stop' : null, target: null, targetKind: null, at: {} };
    if (stop == null && entry && pv && size && room != null && room > 0) { ruler.stop = r2(entry - dir * room / (pv * size)); ruler.stopKind = 'day'; }
    if (ruler.stop != null && entry) {
      if (c.target != null && isFinite(c.target)) { ruler.target = Number(c.target); ruler.targetKind = 'target'; }
      else if (ruler.stopKind === 'stop') { ruler.target = r2(entry + dir * 2 * Math.abs(entry - stop)); ruler.targetKind = '2R'; }
      var far = ruler.target != null ? ruler.target : entry + dir * Math.abs(entry - ruler.stop);
      var span = (far - ruler.stop) * dir || 1;
      var at = function (x) { return Math.max(0, Math.min(1, ((x - ruler.stop) * dir) / span)); };
      ruler.at = { entry: at(entry), price: price != null ? at(price) : null };
    }
    var hold = Math.max(0, Number(c.holdSec) || 0);
    var ring = { sec: hold, of: RING_SEC, stage: hold < RING_SEC ? 'early' : (pnl != null && pnl > 0 ? 'working' : 'late') };
    var noStop = c.hasStop === false || (c.hasStop == null && stop == null);
    var overCap = !!(c.sizeCap && size > Number(c.sizeCap));
    var overRisk = !!(riskUsd != null && c.perTradeStop && riskUsd > Number(c.perTradeStop));
    return {
      pnl: pnl, pnlKnown: pnl != null, pts: pts, pointValue: pv, riskUsd: riskUsd, noStop: noStop, overCap: overCap, overRisk: overRisk,
      roomIfStopped: riskUsd != null && room != null ? r2(room - riskUsd) : null,
      ruler: ruler, ring: ring,
      tone: noStop || overCap ? 'red' : ring.stage === 'late' || overRisk ? 'amber' : 'calm',
    };
  }
  var api = { cockpitView: cockpitView, rootOf: rootOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPTradeCockpit = api;
})(typeof window !== 'undefined' ? window : this);
