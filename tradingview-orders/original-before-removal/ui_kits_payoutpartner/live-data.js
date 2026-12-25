// live-data.js - replaces the mockup's SAMPLE numbers with your REAL data before the screens draw.
// Read-only: it fetches /api/pp-state (built from your DATA folder) and overwrites window.PP fields.
// Anything not listed here is still sample data - a banner says so.
(function () {
  // Which platform feeds the app, for warnings. NinjaTrader is the default (2026-11-08); the last mode the
  // server reported is remembered, so a "server not responding" moment never names the wrong platform.
  window.ppFeedName = function () {
    var nt8 = window.PP && window.PP.nt8, mode = null;
    if (nt8 && (nt8.mode || nt8.enabled !== undefined)) mode = nt8.mode === 'nt8' ? 'nt8' : 'tv';
    if (!mode) { try { mode = localStorage.getItem('pp.feedMode'); } catch (e) {} }
    return mode === 'tv' ? 'TradingView' : window.SizeWords.platformName();
  };
  try {
    var x = new XMLHttpRequest();
    x.open('GET', '/api/pp-state', false); // synchronous on purpose: must finish before the React screens render
    x.send(null);
    if (x.status !== 200) throw new Error('HTTP ' + x.status);
    var s = JSON.parse(x.responseText);
    var PP = window.PP;
    // Also run after every refresh, so Journal and Review move with each trade.
    window.PPApplyState = function (s) {
    if (s.accounts && s.accounts.length) PP.accounts = s.accounts;
    if (s.days) PP.days = s.days;
    // The journal comes only when it changed (journal-delta.js). journalUnchanged means "keep the copy you have";
    // a state with neither the journal nor that flag is an old-style reply, and is treated as before.
    if (Array.isArray(s.journalTrades)) { PP.journalTrades = s.journalTrades; PP.journalVersion = s.journalVersion || null; }
    else if (!s.journalUnchanged) { PP.journalTrades = []; PP.journalVersion = null; }
    PP.clock = s.clock || null;
    PP.insights = s.insights || null;
    PP.activeRules = s.activeRules || null;
    PP.today = s.today || { pnl: 0, peak: 0, trough: 0, n: 0 };
    PP.nt8 = s.nt8 || { enabled: false };
    // Anything but NinjaTrader mode means the server is on the TradingView backup.
    try { localStorage.setItem('pp.feedMode', PP.nt8.mode === 'nt8' ? 'nt8' : 'tv'); } catch (e) {}
    PP.cost = s.cost || [];
    PP.payouts = s.payouts || [];
    if (s.family) PP.family = Object.assign({}, PP.family, s.family);
    PP.terms = Object.assign({}, PP.terms, s.terms || {});
    if (s.dayPlan) PP.dayPlan = Object.assign({}, PP.dayPlan, s.dayPlan);
    PP.news = s.news || [];
    PP.nextNews = s.nextNews || null;
    PP.broker = s.broker || null;
    if (s.rules && s.rules.length) PP.rules = s.rules;
    if (s.mind) PP.mind = s.mind;
    if (s.trades) PP.trades = s.trades;
    if (s.lifetime) PP.lifetime = s.lifetime;
    if (s.forensics) PP.forensics = s.forensics;
    if (s.week) PP.week = s.week;
    if (s.brief) PP.brief = s.brief;
    };
    window.PPApplyState(s);
    PP.hud = 'LIVE · ' + (s.today ? s.today.n : 0) + '/' + window.PPLimitText(s.dayPlan || {}, 'maxTrades', function (v) { return v || '—'; }, '—') + ' trades · day ' + (s.today && s.today.pnl >= 0 ? '+' : '\u2212') + '$' + Math.abs(s.today ? (s.today.pnl || 0) : 0);
    var X = s.lastExit;
    PP.lastExit = X ? {
      verdict: 'Last exit ' + window.SizeWords.price(X.price) + ' (' + (X.side === 'SHORT' ? 'short' : 'long') + ')',
      score: X.date + ' ' + X.time + ' IST',
      detail: 'Closed ' + (X.pnl >= 0 ? '+$' : '\u2212$') + Math.abs(X.pnl),
      money: 'Live comparison appears once a price arrives',
      bias: '', price: X.price, side: X.side
    } : { verdict: 'No closed trade on this account yet', score: '', detail: '', money: '', bias: '' };
    // Never show a made-up price: 0 until the server sends a real one.
    if (PP.instrument) PP.instrument.price = 0;
    window.PP_LIVE = true; window.PP_SLOT = s.activeSlotId || null; window.PP_SNAP = s; window.PP_CLOUD = !!s.cloud;
    if (window.PPPlanBanner) window.PPPlanBanner(s.plan); // cloud desk: "Plan ended" banner (plan-banner.js)
    window.PP_LIVE_AT = s.generatedAt;
    document.addEventListener('DOMContentLoaded', function () {
      var b = document.createElement('div');
      b.setAttribute('role', 'status');
      b.style.cssText = 'position:fixed;right:10px;bottom:70px;z-index:9999;font:600 10.5px/1.4 var(--font-ui,system-ui);padding:3px 9px;border-radius:999px;background:var(--surface,#16150F);color:var(--text-dim,#8890a8);border:1px solid var(--border,#333);cursor:pointer;max-width:22px;overflow:hidden;white-space:nowrap;opacity:.8';
      var full = 'LIVE data · updated ' + new Date(s.generatedAt).toLocaleTimeString() + ' · still SAMPLE: day plan, checklist, trade ticket, playbooks (click to hide)';
      b.textContent = 'i'; b.title = full; var open = false;
      b.onclick = function(){ open=!open; b.textContent = open ? full : 'i'; b.style.maxWidth = open ? '420px' : '22px'; b.style.whiteSpace = open ? 'normal' : 'nowrap'; };
      document.body.appendChild(b);
    });
  } catch (e) {
    window.PP_LIVE = false;
    console.error('[live-data] could not load real data, showing SAMPLE data:', e);
    document.addEventListener('DOMContentLoaded', function () {
      var b = document.createElement('div');
      b.style.cssText = 'position:fixed;inset:0 0 auto 0;z-index:9999;background:#B8333F;color:#fff;font:700 13px system-ui;padding:8px;text-align:center';
      b.textContent = 'Real data failed to load - everything on this screen is SAMPLE data. Do not trade from it.';
      document.body.appendChild(b);
    });
  }
})();
