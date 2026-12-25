// ── Status Rail state (2026-11-03) ───────────────────────────────────────────
// One line under the top bar in place of three (levels, trade strip, checklist
// banner). It shows the one thing that matters now, by priority, as a state the
// trader reads at a glance, and the next right action. Warn-only: it says, it
// never blocks. Pure, and loadable both in the page and in node for tests.
(function (root) {
  var money = function (v) { var n = Math.round(Number(v) || 0); return (n < 0 ? '−$' : '+$') + Math.abs(n).toLocaleString('en-US'); };
  var mmss = function (s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  var rootOf = function (sym) { return String(sym || '').replace(/^.*:/, '').replace(/1!$/, '').replace(/\s.*$/, '').replace(/[FGHJKMNQUVXZ]\d{1,2}$/, '') || ''; };
  var cap = function (s) { s = String(s || '').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

  // Priority: a live trade, then the day limit, the break, the checklist, a level, ready.
  function railState(c) {
    // An unset day limit arrives as 0 (the page routes it through PPLimitText) or, standalone, as the off value
    // (>= 1e8): either way it is no limit, never "0 of 1000000000 trades".
    var n = Number(c.tradesToday) || 0, max = Number(c.maxTrades) || 0;
    if (!(max > 0 && max < 1e8)) max = 0;
    var count = max ? n + ' of ' + max + ' trades' : n + ' trade' + (n === 1 ? '' : 's') + ' · no day limit set';
    if (c.inTrade) {
      var t = c.inTrade, bits = [cap(t.side) + ' ' + t.qty + ' ' + rootOf(t.sym)];
      if (t.unreal != null) bits.push(money(t.unreal));
      if (t.since && t.since !== '—') bits.push(t.since);
      var warn = [];
      if (c.hasStop === false) warn.push('no stop on the account');
      else if (c.hasStop == null && c.stopUnknownText) warn.push(c.stopUnknownText); // F2: forex, stops not sent yet
      if (max && n >= max) warn.push('over your day limit (Pattern 2)');
      return { state: 'IN_TRADE', label: 'IN TRADE', tone: warn.length ? 'amber' : 'blue', text: bits.join(' · ') + (warn.length ? ' · ⚠ ' + warn.join(', ') : ''), action: 'trade' };
    }
    if (max && n > max) return { state: 'DONE', label: 'DONE', tone: 'red', text: count + ': ' + (n - max) + ' past your day limit. This is Pattern 2, the escalation. Close the platform.', action: 'journal' };
    if (max && n === max) return { state: 'DONE', label: 'DONE', tone: 'red', text: count + ': your day is complete. Pattern 2 starts with trade ' + (n + 1) + '.', action: 'journal' };
    // The second loss of the day is said, never turned into a rule the trader didn't set.
    if (Number(c.breakLeftSec) > 0) return { state: 'BREAK', label: 'BREAK', tone: 'amber', text: 'Closed ' + money(c.lastPnl) + ' · ' + mmss(c.breakLeftSec) + ' left · re-read 4H and your level before the next one.' + (Number(c.lossesToday) === 2 && Number(c.lastPnl) < 0 ? ' 2nd loss today.' : ''), action: null };
    if (c.checklistNeeded) return { state: 'CHECK', label: 'CHECK', tone: 'amber', text: 'Checklist not done today.', action: 'checklist' };
    if (c.atLevel) return { state: 'AT_LEVEL', label: 'AT LEVEL', tone: 'amber', text: 'At ' + c.atLevel.label + ' ' + c.atLevel.price + ' · wait for the 15M reaction (step 3).', action: 'levels' };
    return { state: 'READY', label: 'READY', tone: 'green', text: 'Flat · ' + count + ' · day ' + money(c.dayPnl), action: null };
  }

  var api = { railState: railState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPRailState = api;
})(typeof window !== 'undefined' ? window : this);
