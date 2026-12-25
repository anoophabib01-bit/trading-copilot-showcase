// ── Scorecard facts (2026-11-04) ─────────────────────────────────────────────
// A trade receipt's checks as short facts for the Scorecard grid: the number
// against the limit ("Size 5 / 4", "Loss −$120 / −$100"), never the rule's
// name. Pure; the receipt and rules are read, nothing is written.
(function (root) {
  'use strict';
  var num = function (s, i) { var m = String(s || '').match(/-?\d+(?:\.\d+)?/g) || []; return m[i] != null ? m[i] : null; };
  var mmss = function (s) { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  var dur = function (label, which) {
    // "2m 29s (max 15m 00s)" → the first or second duration as m:ss
    var all = String(label || '').match(/(\d+)m\s+(\d+)s/g) || [];
    var p = all[which]; if (!p) return null;
    var m = p.match(/(\d+)m\s+(\d+)s/); return mmss(Number(m[1]) * 60 + Number(m[2]));
  };
  var usd = function (n) {
    n = Number(n);
    if (!isFinite(n)) return '?';
    // Forex keeps its cents (a -$0.26 trade read "Loss -$0"); futures stays whole dollars.
    if (root && root.SizeWords && root.SizeWords.market() === 'forex') return root.SizeWords.money(n);
    return (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
  };
  function factOf(c, r, rules) {
    c = c || {}; r = r || {}; rules = rules || {};
    if (c.notSet) return null; // a rule the trader has not set (cloud desk) is no fact: the scorecard shows nothing
    var pair = function (word, a, b) { return a != null && b != null ? word + ' ' + a + ' / ' + b : word; };
    switch (c.id) {
      case 'size': return pair('Size', num(c.label, 0), num(c.label, 1));
      case 'hold': return pair('Hold', dur(c.label, 0), dur(c.label, 1));
      case 'tradesDay': return pair('Trade', num(c.label, 0), num(c.label, 1));
      case 'tradesSession': return num(c.label, 0) == null ? 'No session' : pair('Session', num(c.label, 0), num(c.label, 1));
      case 'break': if (num(c.label, 0) == null) return 'First trade';
        return pair('Break', num(c.label, 0) != null ? num(c.label, 0) + 'm' : null, num(c.label, 1));
      case 'perTradeStop': {
        // Only the limit stored on the receipt: today's rules may not be the ones it was graded on.
        var lim = r.limits && r.limits.perTradeMaxLoss;
        if (r.pnl != null && isFinite(r.pnl) && Number(r.pnl) >= 0) return 'No loss';
        return 'Loss ' + (r.pnl != null && isFinite(r.pnl) ? usd(r.pnl) : '?') + (lim ? ' / −$' + Math.abs(Math.round(lim)).toLocaleString('en-US') : r.pnl == null ? ' / ?' : '');
      }
      case 'dayStop': return 'Day stop';
      case 'window': return 'Window';
      case 'stop': return 'Stop on';
      case 'addedToLoser': return 'No adding';
      default: return String(c.label || c.id || '');
    }
  }
  /** One letter per trade in the order they closed; "?" for a trade with no grade yet. */
  function dayGrades(list) {
    return (list || []).slice().sort(function (a, b) { return (a.closedAt || 0) - (b.closedAt || 0); }).map(function (r) { return r.grade || '?'; }).join(' ');
  }
  var api = { factOf: factOf, dayGrades: dayGrades };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPScorecardFacts = api;
})(typeof window !== 'undefined' ? window : this);
