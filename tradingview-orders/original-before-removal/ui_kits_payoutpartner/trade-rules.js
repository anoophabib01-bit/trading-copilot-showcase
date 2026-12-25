// ── Trade Card rules (2026-11-04) ────────────────────────────────────────────
// One row per rule for the open trade, instead of a new chat line every time a
// guard fires. A row says what to do, gets more urgent with time (amber, red at
// 1 minute, one escalation at 3 minutes), and clears itself when the position
// shows it fixed. Good news (target reached) is green. Pure; warn-only: nothing
// here places, changes or closes an order.
(function (root) {
  'use strict';
  var ORDER = ['size', 'stop', 'pts', 'pstop', 'adds', 'target'];
  var RED_AT = 60, ESCALATE_AT = 180;
  var usd = function (n) { return '$' + Math.abs(Math.round(Number(n) || 0)).toLocaleString('en-US'); };
  var mmss = function (s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function note(rules, ev, now) {
    var out = Object.assign({}, rules), k = ev && ev.rule;
    if (ORDER.indexOf(k) < 0) return out;
    var old = out[k], reopen = !old || old.resolvedAt != null;
    out[k] = {
      rule: k, since: reopen ? now : old.since, last: now, count: (old ? old.count : 0) + 1,
      first: old && !reopen ? old.first : ev, data: ev, resolvedAt: null, escalated: reopen ? false : old.escalated,
    };
    return out;
  }

  // Whether the position as it is now shows the rule fixed. Facts (a stop that was hit) never clear.
  function fixed(row, live) {
    live = live || {};
    if (row.rule === 'size') return live.size != null && live.cap != null && Number(live.size) <= Number(live.cap);
    if (row.rule === 'stop') return live.hasStop === true;
    return false;
  }

  function settle(rules, live, now) {
    var out = Object.assign({}, rules);
    Object.keys(out).forEach(function (k) {
      var r = out[k];
      if (r.resolvedAt == null && fixed(r, live)) out[k] = Object.assign({}, r, { resolvedAt: now });
    });
    return out;
  }

  function rows(rules, live, now) {
    return ORDER.filter(function (k) { return rules[k]; }).map(function (k) {
      var r = rules[k], d = r.data || {}, done = r.resolvedAt != null || fixed(r, live);
      var age = (now - r.since) / 1000, urgent = age >= RED_AT ? 'red' : 'amber';
      var row = { rule: k, since: r.since, age: age, done: done, lasted: r.resolvedAt != null ? Math.round((r.resolvedAt - r.since) / 1000) : null, count: r.count, escalated: !!r.escalated && !done };
      if (k === 'size') { var size = live && live.size != null ? live.size : d.size, cap = d.cap; row.title = done ? 'Back to your cap' : 'Size ' + size + ', cap ' + cap; row.act = done ? null : 'Close ' + (size - cap) + ' to get back to ' + cap; row.tone = done ? 'done' : urgent; }
      else if (k === 'stop') { row.title = done ? 'Stop placed' : 'No stop'; row.act = done ? null : 'Put a stop in ' + platformName(); row.tone = done ? 'done' : urgent; }
      else if (k === 'pts') { row.title = 'Per-trade stop −' + usd(d.cap) + ' was hit'; row.act = 'Pattern 5: if it is not working, exit'; row.tone = 'amber'; }
      else if (k === 'pstop') { row.title = 'Protection stop reached at −' + usd(r.first.usd); row.act = 'Your stop level is gone. Exit.'; row.tone = 'red'; }
      else if (k === 'adds') { row.title = 'Added to the position (now ' + d.size + ')'; row.act = 'Adding is not in your plan'; row.tone = 'amber'; }
      else if (k === 'target') { row.title = 'Target reached +' + usd(r.first.usd) + (r.count > 1 && d.usd !== r.first.usd ? ' · now +' + usd(d.usd) : ''); row.act = 'Pattern 3: lock it in'; row.tone = 'green'; }
      return row;
    });
  }

  // The rules still broken at 3 minutes that have not had their one sound yet.
  function due(rules, live, now) {
    return ORDER.filter(function (k) {
      var r = rules[k];
      return r && (k === 'size' || k === 'stop') && !r.escalated && r.resolvedAt == null && !fixed(r, live) && (now - r.since) / 1000 >= ESCALATE_AT;
    });
  }
  function escalated(rules, ks) {
    var out = Object.assign({}, rules);
    (ks || []).forEach(function (k) { if (out[k]) out[k] = Object.assign({}, out[k], { escalated: true }); });
    return out;
  }

  // One line for the closed trade's receipt; null when nothing was broken.
  function summary(rules, now) {
    var bits = [];
    ORDER.forEach(function (k) {
      var r = rules[k]; if (!r) return;
      var lasted = ((r.resolvedAt != null ? r.resolvedAt : now) - r.since) / 1000;
      if (k === 'size') bits.push('oversize for ' + mmss(lasted));
      else if (k === 'stop') bits.push('no stop for ' + mmss(lasted));
      else if (k === 'pts') bits.push('per-trade stop hit');
      else if (k === 'pstop') bits.push('protection stop reached');
      else if (k === 'adds') bits.push('added to the position');
    });
    if (!bits.length) return null;
    return bits.length + ' rule' + (bits.length === 1 ? '' : 's') + ' broken: ' + bits.join(', ') + '.';
  }

  var api = { note: note, settle: settle, rows: rows, due: due, escalated: escalated, summary: summary, ORDER: ORDER };
  // F2: the platform a trader reads (page: SizeWords; server tests: the market profile).
  function platformName() {
    if (root && root.SizeWords) return root.SizeWords.platformName();
    return typeof require === 'function' ? require('../../../../size-words').platformName() : 'NinjaTrader'; // futures-only: fallback
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPTradeRules = api;
})(typeof window !== 'undefined' ? window : this);
