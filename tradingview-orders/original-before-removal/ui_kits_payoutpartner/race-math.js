// ── Race to payout (2026-11-05) ──────────────────────────────────────────────
// The account's balance between its trailing floor and its target, plus the
// Rules-you path: the same trades with the rule-breaking ones left out (the same
// rule the payout clock uses). Built only from logged days and journal trades;
// a value the data can't give is null, never a guess.
(function (root) {
  var GRADE = { A: 4, B: 3, C: 2, D: 1 };
  var LETTER = ['', 'D', 'C', 'B', 'A'];

  // days: [{iso, d, pnl, n}], trades: [{iso, pnl, mistake, g}], start, target, floorNow (the account's real floor),
  // balanceNow (the account's real balance, for To target and Cushion),
  // from: optional first iso of the window. The balance always counts every day before the window.
  function race(o) {
    var days = (o.days || []).slice().sort(function (a, b) { return a.iso < b.iso ? -1 : 1; });
    if (!days.length || o.start == null) return null;
    var byDay = {};
    (o.trades || []).forEach(function (t) { (byDay[t.iso] = byDay[t.iso] || []).push(t); });
    var bal = o.start, rules = o.start, best = o.start, pts = [];
    days.forEach(function (d) {
      var ts = byDay[d.iso] || [];
      var clean = ts.length ? ts.filter(function (t) { return !t.mistake || t.mistake === '—'; }).reduce(function (a, t) { return a + (Number(t.pnl) || 0); }, 0) : Number(d.pnl) || 0;
      bal += Number(d.pnl) || 0; rules += clean; best = Math.max(best, bal);
      var grades = ts.map(function (t) { return t.g; }).filter(function (g) { return GRADE[g]; });
      var avg = grades.length ? Math.round(grades.reduce(function (a, g) { return a + GRADE[g]; }, 0) / grades.length) : 0;
      pts.push({ iso: d.iso, d: d.d, pnl: Number(d.pnl) || 0, n: d.n || ts.length, bal: bal, rules: rules, rulesPnl: clean, cost: clean - (Number(d.pnl) || 0), best: best, grades: grades, grade: LETTER[avg] || null });
    });
    var last = pts[pts.length - 1];
    var now = o.balanceNow != null ? o.balanceNow : last.bal; // the facts match the left panel
    var dd = o.floorNow != null ? last.best - o.floorNow : null;
    pts.forEach(function (p) { p.floor = dd != null ? p.best - dd : null; delete p.best; });
    var win = o.from ? pts.filter(function (p) { return p.iso >= o.from; }) : pts;
    var before = o.from ? pts.filter(function (p) { return p.iso < o.from; }) : [];
    return {
      points: win,
      start: o.start, target: o.target != null ? o.target : null,
      floorStart: dd != null ? o.start - dd : null,
      openBal: before.length ? before[before.length - 1].bal : o.start,
      toTarget: o.target != null ? o.target - now : null,
      cushion: o.floorNow != null ? now - o.floorNow : null,
      cost: win.reduce(function (a, p) { return a + p.cost; }, 0),
    };
  }

  var api = { race: race };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPRaceMath = api;
})(typeof window !== 'undefined' ? window : this);
