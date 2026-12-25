// live-ws.js - live session layer for the PayoutPartner mockup. READ-ONLY: it only LISTENS to the
// server (and asks for status). It never sends an order, a rule change or an account action.
// Feeds the screens: TradingView connection (kill bar), guards, live price, today's P&L,
// IN TRADE strip, position open/close toasts, and the server link itself.
(function () {
  var ui = null, queue = [];
  function call(fn) { if (ui) { try { fn(ui); } catch (e) { console.error('[live-ws]', e); } } else queue.push(fn); }
  window.PPLiveBind = function (setters) { ui = setters; queue.splice(0).forEach(call); };

  function guardState(g) {
    if (!g) return null;
    var m = g.mode || (g.armed ? 'armed' : 'off');
    if (m === 'off') return { state: 'off', label: 'OFF', detail: 'OFF' };
    if (m === 'blind' || m === 'stale' || /^blind/.test(m)) { var lb = m === 'stale' ? 'STALE' : 'BLIND'; return { state: 'blind', label: lb, detail: lb + ' · position read failing' }; }
    if (m === 'alarm-only') return { state: 'armed', label: 'WATCHING', detail: 'WATCHING · alerts you' + (g.sizeCap && g.sizeCap < 1e8 ? ' above ' + g.sizeCap : g.cap ? ' at -$' + g.cap : '') };
    if (m === 'armed') return { state: 'armed', label: 'ARMED', detail: 'ARMED' + (g.sizeCap && g.sizeCap < 1e8 ? ' · cap ' + g.sizeCap : g.cap ? ' · $' + g.cap : '') };
    // Green is earned. failed / not-running / close-failed / fired-still-open, and
    // any mode added later, used to fall through to ARMED.
    var why = { 'failed': 'tried to act and failed', 'not-running': 'switched on but not running', 'close-failed': 'could not close the position', 'fired-still-open': 'fired but the position is still open' }[m] || ('unknown state: ' + m);
    return { state: 'failed', label: 'NOT PROTECTING', detail: 'NOT PROTECTING · ' + why };
  }
  // A guard whose rule the trader has not set reads grey "off", never green "armed" at an off value.
  var GUARD_RULE = { size: 'sizeCap', stop: 'perTradeStopUsd' };
  function setGuardFrom(id, g) {
    var s = guardState(g); if (!s) return;
    var ns = (window.PP_RULES || {}).notSet || [];
    if (GUARD_RULE[id] && ns.indexOf(GUARD_RULE[id]) !== -1) s = { state: 'off', label: 'OFF', detail: 'OFF · rule not set' };
    call(function (u) { u.setGuards(function (list) { return list.map(function (x) { return x.id === id ? Object.assign({}, x, s) : x; }); }); });
  }
  var hb = null, qt = null, cs = null, mcpReq = {}, ws = null, lastMsgAt = 0, nextReq = 900000, chats = {}, reviews = {}, po3s = {};
  function shortSym(s) { return String(s || '').replace(/^[A-Z_]+:/, '').replace(/1!$/, '').replace(/[0-9!]+$/, '') || null; }
  // ── Alerts ──────────────────────────────────────────────────────────────────
  // Every discipline / guard / execution event the server broadcasts must reach the
  // screen, worded the same as the classic page (renderer/app.js). Each one is also kept
  // in window.PP_ALERTS (newest last, capped) so an alerts panel can list them later.
  window.PP_ALERTS = window.PP_ALERTS || [];
  var alertSeen = {};
  function beep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var a = window.__ppAudio = window.__ppAudio || new C();
      [0, 0.18].forEach(function (d) { var o = a.createOscillator(), g = a.createGain(); o.frequency.value = 660; g.gain.value = 0.06; o.connect(g); g.connect(a.destination); o.start(a.currentTime + d); o.stop(a.currentTime + d + 0.1); });
    } catch (_) {}
  }
  // ── Session Thread routing (2026-11-03) ────────────────────────────────────
  // Where each notification goes. 'popup' still pops up (and also lands in the
  // chat); 'thread' goes into the chat only; 'backstage' goes to the collapsed
  // "Behind the scenes" list. Keys are the third argument of alertUser; a key
  // ending in '*' matches any key with that start. Unknown keys go to the chat.
  var ROUTES = {
    'protect-no-stop': 'popup', 'oversize': 'popup',
    'protect-adds-to-position': 'thread', 'pts': 'thread', 'mistake': 'thread', 'session-alert': 'thread',
    'nt8-problem': 'thread', 'advice': 'thread', 'loop': 'thread', 'auto-end-day': 'thread', 'rules-error': 'thread',
    'tc': 'thread', 'check-*': 'thread', 'stop-hit': 'thread', 'take-profit': 'thread', 'position-protection': 'thread',
    'receipt': 'backstage',
    'gu-*': 'backstage', 'generic-*': 'backstage', 'slf-*': 'backstage', 'pnl-x': 'backstage', 'server-error': 'backstage',
    'overnight': 'backstage', 'always-on-*': 'backstage', 'panel-repair-failed': 'backstage', 'panel-repair-escalated': 'backstage',
    'point-value-warning': 'backstage', 'panel-repair-recovered': 'backstage', 'day-trades-repaired': 'backstage',
    'tv-broker-selfheal': 'backstage', 'panel-repaired': 'backstage', 'panel-summary-unsupported': 'backstage',
    'debate-escalation': 'backstage', 'trade-closed': 'backstage',
  };
  function routeOf(key) {
    var k = String(key || '');
    if (ROUTES[k]) return ROUTES[k];
    for (var r in ROUTES) if (r.slice(-1) === '*' && k.indexOf(r.slice(0, -1)) === 0) return ROUTES[r];
    return 'thread';
  }
  window.PP_BACKSTAGE = window.PP_BACKSTAGE || [];
  function backstage(text, tone, key) {
    window.PP_BACKSTAGE.push({ at: Date.now(), text: text, tone: tone || 'info', key: key || null });
    if (window.PP_BACKSTAGE.length > 200) window.PP_BACKSTAGE.shift();
    call(function (u) { if (u.bump) u.bump(); });
  }
  // A chat message that can be updated in place by id.
  function thread(msg) { msg.type = 'thread'; msg.at = msg.at || Date.now(); call(function (u) { if (u.thread) u.thread(msg); else if (u.debrief) u.debrief(msg.title + (msg.lines ? '\n' + msg.lines.map(function (l) { return l.text; }).join('\n') : '')); }); }
  window.PPThread = thread;

  // The open trade's thread: opened, warnings, close, then the receipt.
  var curTrade = null;
  function tradeLine(text, tone) {
    if (!curTrade) return false;
    curTrade.lines.push({ at: Date.now(), text: text, tone: tone || 'info' });
    thread(curTrade); return true;
  }

  function alertUser(text, tone, key, noLine) {
    if (!text) return;
    var now = Date.now(), k = (key || 'x') + '|' + text;
    if (alertSeen[k] && now - alertSeen[k] < 60000) return; // same alert inside a minute = one alert
    alertSeen[k] = now;
    window.PP_ALERTS.push({ at: now, text: text, tone: tone || 'info', key: key || null });
    if (window.PP_ALERTS.length > 200) window.PP_ALERTS.shift();
    var route = routeOf(key);
    if (route === 'backstage') { backstage(text, tone, key); return; }
    // In a trade, its warnings belong in that trade's thread; otherwise a message of its own.
    if (!(noLine && curTrade) && !tradeLine(text, tone)) thread({ id: 'n-' + now + '-' + Math.random().toString(36).slice(2, 6), title: text, tone: tone || 'info' });
    // 2026-11-04 Anoop: one card from the start of a trade to its end. While a trade is open
    // its alerts live only in that card: no pop-ups, no bell count.
    if (curTrade && curTrade.status === 'open') return;
    if (route !== 'popup') { call(function (u) { if (u.bump) u.bump(); }); return; }
    // One popup of each kind per trade; later ones (size 5, then 6) update the trade's thread only.
    // One popup of each kind per trade, kept up to date: size 5 then 6 changes the
    // same popup's text instead of stacking a second one or leaving the old size.
    var slot = curTrade ? curTrade.id + '|' + key : null;
    if (curTrade) { curTrade.popped = curTrade.popped || {}; if (curTrade.popped[key]) { call(function (u) { u.notify(text, tone, slot); if (u.bump) u.bump(); }); return; } curTrade.popped[key] = true; }
    if (tone === 'warn') beep(); // neutral double-tap, same idea as the classic page: the words carry the urgency
    call(function (u) { u.notify(text, tone, slot || undefined); if (u.bump) u.bump(); });
  }
  // 2026-11-04 Trade Card: one row per rule for the open trade (trade-rules.js),
  // updated in place, instead of a new line each time a guard fires. Warn-only.
  // 2026-11-12: the card follows the POSITION, not the "opened" message. That message is sent once,
  // to whichever page is connected at that second, so a desk opened, reloaded or reconnected
  // mid-trade had no card until a guard happened to fire. A position read that still lists a trade
  // whose receipt has already arrived is older than that close, and never reopens a card.
  var lastTradeClosedAt = 0;
  // 2026-11-20 (position-summary.js): the card reads EVERY open position, not positions[0]. With MNQ 2 and MGC 4
  // open, the old read judged size on MNQ's 2. Without the helper it falls back to exactly the old first-position read.
  var rootOf = function (s) { return String(s || window.SizeWords.defaultSymbol()).replace(/[A-Z]\d{1,2}$/, ''); };
  function openSummary() {
    var list = window.PP_PROTECTION && window.PP_PROTECTION.positions;
    if (window.PPPositionSummary) return window.PPPositionSummary.summarize(list);
    var p = (list || [])[0];
    return p && p.size ? { count: 1, positions: [p], largest: p, size: Number(p.size), hasStop: p.hasStop, holdSec: p.holdSec || 0, noStopHoldSec: p.hasStop === false ? (p.holdSec || 0) : 0 } : null;
  }
  function cardFromPosition(now) {
    var sum = openSummary();
    if (curTrade || !sum) return;
    var openedAt = now - (sum.holdSec || 0) * 1000;
    if (openedAt <= lastTradeClosedAt) return;
    var p = sum.largest;
    var title = window.PPPositionSummary ? window.PPPositionSummary.cardTitle(sum, rootOf) : 'TRADE · ' + String(p.side || '').toUpperCase() + ' ' + p.size + ' ' + rootOf(p.symbol);
    curTrade = { id: 'trade-' + openedAt, title: title, status: 'open', openedAt: openedAt, lines: [], popped: {}, fromState: true };
  }
  function ruleEvent(ev) {
    if (!window.PPTradeRules) return false;
    cardFromPosition(Date.now());
    if (!curTrade) return false;
    curTrade.rules = window.PPTradeRules.note(curTrade.rules || {}, ev, Date.now());
    thread(curTrade); return true;
  }
  function liveForRules() {
    // Size is the LARGEST position, the same one the server's oversize guard acts on; a stop counts as set only
    // when every position has one.
    var sum = openSummary();
    var cap = curTrade && curTrade.rules && curTrade.rules.size ? curTrade.rules.size.data.cap : (window.PP_RULES || {}).sizeCap;
    return { size: sum ? sum.size : null, cap: cap != null ? cap : null, hasStop: sum ? sum.hasStop : null };
  }
  setInterval(function () {
    var TR = window.PPTradeRules, now = Date.now(); if (!TR) return;
    cardFromPosition(now);
    if (!curTrade || curTrade.status !== 'open') return;
    curTrade.rules = curTrade.rules || {};
    var live = liveForRules();
    // The no-stop and oversize alarms fire once; a screen opened later learns both from the position.
    var sum = openSummary();
    if (sum && sum.hasStop === false && sum.noStopHoldSec >= 20 && !curTrade.rules.stop) curTrade.rules = TR.note(curTrade.rules, { rule: 'stop' }, now - (sum.noStopHoldSec * 1000));
    var sz = curTrade.rules.size;
    if (sum && live.cap != null && sum.size > Number(live.cap) && (!sz || sz.resolvedAt != null)) curTrade.rules = TR.note(curTrade.rules, { rule: 'size', size: sum.size, cap: Number(live.cap) }, now);
    curTrade.rules = TR.settle(curTrade.rules, live, now);
    var due = TR.due(curTrade.rules, live, now);
    if (due.length) {
      curTrade.rules = TR.escalated(curTrade.rules, due);
      beep(); // one sound; the row itself says it is still broken after 3 minutes
    }
    thread(curTrade);
  }, 5000);
  // 2026-11-03 fix cards: one card per known problem in the Session Thread, kept up to date.
  var fixShown = {}, fixLive = null;
  function fixCard(code, fix, resolvedAt) {
    thread({ id: 'fix-' + code, title: resolvedAt ? '✓ Solved: ' + fix.title : fix.title, tone: resolvedAt ? 'info' : 'warn', fix: Object.assign({}, fix, { resolvedAt: resolvedAt || null }) });
  }
  function showFix(m) {
    if (m.problem && m.fix) {
      if (fixLive && fixLive !== m.code && fixShown[fixLive]) fixCard(fixLive, fixShown[fixLive], Date.now()); // that step is done; a new one follows
      fixShown[m.code] = m.fix; fixLive = m.code; fixCard(m.code, m.fix, null); return;
    }
    if (m.problem) { alertUser('⚠ ' + m.problem, 'warn', 'nt8-problem'); return; }
    var done = m.resolvedCode || fixLive;
    if (done && fixShown[done]) fixCard(done, fixShown[done], Date.now()); else alertUser('✅ ' + window.ppFeedName() + ' connected again.', undefined, 'nt8-problem');
    fixLive = null;
  }
  var pendingChecks = {};
  // What Jessi's app_do tool can ask this page to do. Anything V3 cannot do answers honestly, never silently.
  var V3_TABS = { analysis: 'today', journal: 'journal', trades: 'journal', rules: 'rules', insights: 'review', cost: 'accounts', plan: 'rules', checklist: 'checklist', week: 'review', forensics: 'review', lifetime: 'accounts', align: 'rules', ladder: 'rules', brief: 'today' };
  function runAppAction(action, args) {
    args = args || {};
    switch (action) {
      case 'refresh_price': if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'mcp-call', name: 'quote_get', args: {}, reqId: ++nextReq })); return Promise.resolve({ ok: true, result: 'Price refreshed.' });
      case 'mark_london': fire({ type: 'mark-london-levels' }); return Promise.resolve({ ok: true, result: 'Marking London levels on the chart.' });
      case 'mark_ny': fire({ type: 'mark-ny-levels' }); return Promise.resolve({ ok: true, result: 'Marking NY levels on the chart.' });
      case 'switch_tab': {
        var t = V3_TABS[String(args.tab || '').toLowerCase()];
        if (!t) return Promise.resolve({ ok: false, result: 'Unknown tab "' + args.tab + '".' });
        call(function (u) { if (u.goTab) u.goTab(t); });
        return Promise.resolve({ ok: true, result: 'Switched to the ' + t + ' tab.' });
      }
      case 'add_journal': {
        var text = String(args.text || '').trim();
        if (!text) return Promise.resolve({ ok: false, result: 'Nothing to journal - no text given.' });
        return request({ type: 'journal-add', text: text }).then(function () { return { ok: true, result: 'Journaled: "' + text + '".' }; }, function (e) { return { ok: false, result: 'Journal save failed: ' + e.message }; });
      }
      case 'end_session': call(function (u) { if (u.goTab) u.goTab('review'); }); return Promise.resolve({ ok: true, result: 'Opened Review.' });
      // B11: remaining app actions. switch_account / log_fee / log_payout are real writes;
      // set_balance and clear_insights are refused honestly (V3 balance is ledger-derived,
      // and V3 has no localStorage insights to clear).
      case 'switch_account': {
        var size = String(args.size || '').toLowerCase(), mode = String(args.mode || '').toLowerCase();
        if (['25k', '50k', '100k', '150k'].indexOf(size) < 0 || ['eval', 'funded'].indexOf(mode) < 0) return Promise.resolve({ ok: false, result: 'Bad account. size must be 50k/100k/150k, mode eval/funded.' });
        return window.PPLiveAct.switchAccountBySizeMode(size, mode);
      }
      case 'log_fee': return window.PPLiveAct.logFee(args);
      case 'log_payout': return window.PPLiveAct.logPayout(args);
      case 'set_balance': return Promise.resolve({ ok: false, result: 'V3 computes balance from the ledger and does not overwrite it here — use Classic if you must.' });
      case 'clear_insights': return Promise.resolve({ ok: false, result: 'V3 has no localStorage insights to clear — use Classic for that.' });
      default: return Promise.resolve({ ok: false, result: 'The V3 screen cannot run "' + action + '" yet (use the Classic page for that). Nothing was changed.' });
    }
  }
  // ── Live account / today / last-exit refresh ────────────────────────────────
  // The server folds every close into the ledger, then /api/pp-state recomputes
  // balance / floor / cushion / today / last-exit. Re-read it on trade events so
  // the left panel (cushion to floor, Today, since-last-exit) moves with each trade
  // instead of freezing at the load-time snapshot.
  var ckQueue = Promise.resolve();
  var refreshTimer = null, lastAcctKey = null, lastExitAt = null, lastBrokerKey = null, lastLiveBalance = null, bootSnap = window.PP_SNAP || null;
  function lastExitShape(X) {
    if (!X) return { verdict: 'No closed trade on this account yet', score: '', detail: '', money: '', bias: '' };
    return {
      verdict: 'Last exit ' + window.SizeWords.price(X.price) + ' (' + (X.side === 'SHORT' ? 'short' : 'long') + ')',
      score: X.date + ' ' + X.time + ' IST',
      detail: 'Closed ' + (X.pnl >= 0 ? '+$' : '\u2212$') + Math.abs(X.pnl),
      money: 'Live comparison appears once a price arrives',
      bias: '', price: X.price, side: X.side
    };
  }
  // How far price has run since the last exit today. Yesterday's exit says nothing about now.
  function exitDrift(px) {
    // 2026-11-03: in NinjaTrader mode the server reads the exit on its own instrument (last-exit-read).
    if (window.PP_EXIT_SERVER) return;
    var X = window.PP.lastExit, snap = window.PP_SNAP && window.PP_SNAP.lastExit;
    if (!X || !X.price || !snap || !snap.at) return;
    var istDay = function (ms) { return new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); };
    if (istDay(Number(snap.at)) !== istDay(Date.now())) { setExitMoney('Live comparison runs on the day of the exit'); return; }
    var d = Math.round((px - X.price) * (X.side === 'SHORT' ? -1 : 1) * 4) / 4;
    setExitMoney((d >= 0 ? 'Ran on +' : 'Came back \u2212') + Math.abs(d) + ' pts since your exit');
  }
  function setExitMoney(text) {
    var X = window.PP.lastExit;
    if (X.money === text) return;
    X.money = text;
    call(function (u) { if (u.bump) u.bump(); });
  }
  // The quote carries its bar time. Up to a 4H chart, a bar older than 5 hours means the market is closed.
  // Cloud desk (2026-11-13): the price comes from the Connector's levels result with its age instead,
  // about once a minute; older than 2 minutes greys the dot.
  var QUOTE_OLD_MS = 120000;
  function quoteAge(barSec, ageMs) {
    var tf = Number(window.PP_TF);
    var fromPc = ageMs != null;
    var stale = fromPc ? ageMs > QUOTE_OLD_MS : !!barSec && Number.isFinite(tf) && tf <= 240 && Date.now() / 1000 - barSec > 5 * 3600;
    window.PP_QUOTE_WHY = !fromPc ? null : !isFinite(ageMs) ? 'No price from your PC in the last 10 minutes' : stale ? 'Price from your PC, ' + Math.round(ageMs / 60000) + ' min old' : 'Price from your PC, updates about once a minute';
    if (stale === !!window.PP_QUOTE_STALE) return;
    window.PP_QUOTE_STALE = stale;
    call(function (u) { if (u.bump) u.bump(); });
  }
  // The bridge connects after the page loads, and the state only refreshes on trade events.
  var NT8_STATUS_MS = 30000;
  setInterval(function () {
    fetch('/api/pp-state', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      window.PP.nt8 = s.nt8 || { enabled: false }; window.PP_CLOUD = !!s.cloud;
      if (window.PPPlanBanner) window.PPPlanBanner(s.plan); // the plan can end (or be paid) while the desk is open
    }).catch(function () {});
  }, NT8_STATUS_MS);

  function refreshState() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      // Say which journal we already hold, so an unchanged one is not sent again (journal-delta.js).
      var have = window.PP && window.PP.journalVersion;
      fetch('/api/pp-state' + (have ? '?have=' + encodeURIComponent(have) : ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
        if (!s || !Array.isArray(s.accounts)) return;
        var acct = (s.accounts || []).filter(function (a) { return a.active; })[0] || s.accounts[0];
        if (acct) {
          var key = [acct.balance, acct.floor, acct.target, acct.start].join('|');
          if (key !== lastAcctKey) {
            lastAcctKey = key;
            call(function (u) { if (u.setAcct) u.setAcct({ balance: acct.balance, floor: acct.floor, target: acct.target, start: acct.start, drift: acct.drift, balanceSource: acct.balanceSource, stage: acct.stage }); });
          }
          if (s.today) call(function (u) { if (u.setToday) u.setToday(s.today); });
          if (s.lastExit && s.lastExit.at !== lastExitAt) {
            lastExitAt = s.lastExit.at;
            call(function (u) { if (u.setLastExit) u.setLastExit(lastExitShape(s.lastExit)); });
          }
        }
        window.PP_SNAP = s;
        if (window.PPApplyState) window.PPApplyState(s);
        call(function (u) { if (u.bump) u.bump(); });
      }).catch(function () {});
    }, 800);
  }
  // Real Jessi (server-side agent with full data access). history = [{role,content}], last 20 like the old UI.
  var reqs = {}, postReviews = {};
  var ACCT_LS_KEYS = ['copilot_gr_history', 'copilot_balance_ledger', 'copilot_day_trades', 'copilot_loop', 'copilot_guardrail_v1', 'copilot_ck_history', 'copilot_pb_tags', 'copilot_maemfe', 'copilot_goodtrades', 'copilot_checklist_plan', 'copilot_eval_milestones', 'copilot_alok_memory', 'copilot_ladder_actuals']; // same list as renderer/app.js
  function request(o, timeoutMs) {
    return new Promise(function (res, rej) {
      if (!ws || ws.readyState !== 1) return rej(new Error('Not connected to the PayoutPartner server.'));
      var id = ++nextReq; o.reqId = id; reqs[id] = { res: res, rej: rej };
      ws.send(JSON.stringify(o));
      setTimeout(function () { if (reqs[id]) { delete reqs[id]; rej(new Error('No answer from the server in ' + Math.round((timeoutMs || 30000) / 1000) + ' s')); } }, timeoutMs || 30000);
    });
  }
  function fire(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; }
  // Chart drawing only (same messages as the old UI buttons) - never orders.
  // Stops the reply in progress. The server aborts the model call; this ends the bubble now.
  window.PPLiveChatCancel = function () {
    var id = window.__ppChatReq, c = id && chats[id];
    if (!c) return false;
    fire({ type: 'cancel-request', reqId: id });
    delete chats[id];
    c.error('Stopped.');
    return true;
  };
  window.PPLiveAct = {
    // End session: the saved post-session review, delivered into the chat.
    endSessionReview: function () {
      return this.postReview({ status: function () {}, token: function () {},
        done: function (f) { call(function (u) { if (f && u.debrief) u.debrief(f); }); },
        error: function (m) { call(function (u) { u.notify('⚠ Session review failed: ' + m, 'warn'); }); } });
    },
    // Daily session panels (v3-daily.jsx)
    getBrief: function (refresh) { return request({ type: 'brief-get', refresh: !!refresh }, 60000); },
    getPerf: function () { return request({ type: 'perf-get' }); },
    getWatchers: function () { return fire({ type: 'watchers-get' }); },
    getArmed: function () { return fire({ type: 'armed-setup-get' }); },
    signalDecide: function (decision, signalTs) { return new Promise(function (res, rej) { window.__ppDecision = res; if (!fire({ type: 'signal-decision', decision: decision, signalTs: signalTs })) rej(new Error('Not connected')); }); },
    runOvernight: function () { return fire({ type: 'overnight-scan-run' }); },
    coachNote: function (text) { return fire({ type: 'day-coach-note', text: text }); },
    logSessionTrade: function (trade) { return request({ type: 'session-trade', trade: trade }); },
    getTradingMode: function () { return request({ type: 'trading-mode-get' }); },
    // 2026-11-03 Rulebook: read it, change one rule for one style, or reset a style.
    getRulebook: function () { return request({ type: 'rulebook-get' }).then(function (m) { window.PP_RULEBOOK_LIVE = m.data; return m.data; }); },
    setStyleRule: function (style, field, value) { return request({ type: 'style-rule-set', style: style, field: field, value: value }); },
    resetStyleRules: function (style) { return request({ type: 'style-rules-reset', style: style }); },
    // 2026-11-18 one rulebook: save the whole rulebook (the server decides what loosens), or mark the first-open pop-up seen.
    saveRulebook: function (payload) { return request({ type: 'rulebook-save', data: payload || {} }); },
    markRulebookSeen: function () { return fire({ type: 'rulebook-seen' }); },
    // 2026-11-20 rulebook-carry.js: take another account card's rules, or say no to the offer for this card.
    copyRulebook: function (from) { return request({ type: 'rulebook-copy', from: from }).then(function (m) { if (!m.ok) throw new Error(m.error || 'not copied'); return m; }); },
    declineRulebookCopy: function () { return fire({ type: 'rulebook-copy-decline' }); },
    // 2026-11-19 guide once per user: has this user seen the tour on any desk? Marking it is stored on the desk and the cloud.
    // `unknown` = the desk could not find out (the cloud flag is not deployed yet). Treated as SEEN, so an
    // existing trader is never shown the tour again on a guess; "? Tour" in ⋯ More always opens it.
    getGuideSeen: function () { return request({ type: 'guide-get' }, 8000).then(function (m) { return m.unknown ? true : !!m.seen; }); },
    markGuideSeen: function () { return fire({ type: 'guide-seen' }); },
    // 2026-11-03 receipts: today's cards, commit an if-then plan, ask the Loop why.
    getReceipts: function () { return request({ type: 'receipts-get' }).then(function (m) { window.PP_RECEIPTS = m.receipts || []; window.PP_KEPT = m.kept || null; return m; }); },
    commitPlan: function (checkId, text, receiptId) { return request({ type: 'trade-plan-commit', checkId: checkId, text: text, receiptId: receiptId }); },
    askWhy: function (kind) { return request({ type: 'loop-run', kind: kind || undefined }); },
    // 2026-11-03 Session Thread: a decision pressed in the chat ("I'm stopping") is recorded.
    recordDecision: function (kind, text) { return request({ type: 'session-decision', kind: kind, text: text }); },
    getBackstage: function () { return (window.PP_BACKSTAGE || []).slice(); },
    // 2026-11-03: is any AI key usable? With none, the chat answers from code.
    getAiStatus: function () { return request({ type: 'ai-status-get' }); },
    // 2026-11-03 Brains
    getBrains: function () { return request({ type: 'brains-get' }); },
    testBrains: function (geminiAnswer) { return request({ type: 'brains-test', geminiAnswer: !!geminiAnswer }); },
    setBrainKey: function (provider, key) { return request({ type: 'brains-key-set', provider: provider, key: key }); },
    setActionPolicy: function (action, value) { return request({ type: 'app-action-policy-set', action: action, value: value }); },
    setBrainMode: function (value) { return request({ type: 'brains-mode-set', value: value }); },
    // 2026-11-03 Your data
    getDataFolder: function () { return request({ type: 'data-folder-get' }); },
    setDataFolder: function (dir, mode) { return request({ type: 'data-folder-set', dir: dir, mode: mode }, 600000); },
    keepDataFolder: function () { return request({ type: 'data-folder-keep' }); },
    // 2026-11-03 Account Cards
    pickFolder: function (title, start) { return request({ type: 'folder-pick', title: title, start: start || '' }, 11 * 60 * 1000).then(function (r) { return r.path || null; }); },
    getAccountFolders: function () { return request({ type: 'account-folders-get' }); },
    moveAccountFolder: function (slotId, dir) { return request({ type: 'account-folder-move', slotId: slotId, dir: dir == null ? null : dir }, 600000); },
    getNt8Accounts: function () { return request({ type: 'nt8-accounts-get' }); },
    getFirmCatalog: function () { return request({ type: 'firm-catalog' }).then(function (r) { return r.data || r; }); },
    selectFirm: function (packId) { return request({ type: 'firm-select', packId: packId }); },
    // One step: active account, size, stage, NinjaTrader account read and firm rules together.
    linkAccount: function (slotId, brokerAccount) { return request({ type: 'account-link', slotId: slotId, brokerAccount: brokerAccount }).then(function (r) { if (!r.ok) throw new Error(r.error || 'Not linked.'); return r; }); },
    // 2026-11-04 Sync with NinjaTrader: preview reads only; apply adds the cards picked and fills missing trades on every linked card.
    ntSyncPreview: function () { return request({ type: 'nt-sync-preview' }, 60000); },
    ntSyncApply: function (cards, history) { return request({ type: 'nt-sync-apply', cards: cards || [], history: history !== false }, 120000); },
    // 2026-11-03 desk: the sections the trader hid, saved on the server.
    getDesk: function () { return request({ type: 'desk-get' }); },
    setDesk: function (key, hidden) { return request({ type: 'desk-set', key: key, hidden: !!hidden }).then(function (r) { if (r.error) throw new Error(r.error); return r; }); },
    // 2026-11-03 Levels ladder: your own levels, per account and instrument.
    addUserLevel: function (o) { return request({ type: 'user-levels-add', price: o.price, name: o.name, removeWhenBroken: !!o.removeWhenBroken, paste: o.paste }).then(function (r) { if (r.error) throw new Error(r.error); return r; }); },
    removeUserLevel: function (id) { return request({ type: 'user-levels-remove', id: id }); },
    getTradingRoot: function () { return request({ type: 'trading-root-get' }); },
    setTradingRoot: function (root) { return request({ type: 'trading-root-set', root: root }).then(function (r) { if (r.error) throw new Error(r.error); return r; }); },
    getMorningRecap: function () { return request({ type: 'morning-recap-get' }); },
    fixCheck: function () { return request({ type: 'fix-check' }).then(function (r) { showFix({ problem: r.problem, code: r.code, fix: r.fix, resolvedCode: r.solved ? fixLive : null }); return r; }); },
    getJourneys: function () { return request({ type: 'accounts-journey' }).then(function (r) { return r.journeys || {}; }); },
    getPastAccounts: function () { return request({ type: 'past-accounts' }).then(function (r) { return r.accounts || []; }); },
    switchAccount: function (slotId, force) { return request({ type: 'account-switch', slotId: slotId, force: !!force }); },
    setTradingMode: function (mode) { return fire({ type: 'trading-mode-set', mode: mode }); },
    // Account picker (same writes the old gate made). config-set has no reqId reply, so fire in order.
    // The picker opens as the page loads: reuse that load's snapshot once instead of re-reading it.
    acctState: function () {
      var boot = bootSnap; bootSnap = null;
      if (boot && Date.now() - new Date(boot.generatedAt).getTime() < 3000) return Promise.resolve(boot);
      return fetch('/api/pp-state', { cache: 'no-store' }).then(function (r) { return r.json(); });
    },
    acctUpdate: function (slotId, patch) { var self = this;
      return self.acctState().then(function (st) {
        var slots = (st.slots || []).map(function (x) { return Object.assign({}, x); });
        var sl = slots.filter(function (x) { return x.id === slotId; })[0]; if (!sl) throw new Error('slot not found');
        Object.assign(sl, patch);
        fire({ type: 'config-set', key: 'acctSlots', value: slots });
        if (patch.size && slotId === st.activeSlotId) fire({ type: 'config-set', key: 'accountSize', value: patch.size });
        if (patch.name || patch.size || patch.stage) return request({ type: 'data-load', key: 'meta__' + slotId }).then(function (r) {
          var m = r && r.data; if (!m) return true; Object.assign(m, patch, { updatedAt: new Date().toISOString() });
          return request({ type: 'data-save', key: 'meta__' + slotId, payload: m }); });
        return true; }); },
    acctUse: function (slot) {
      fire({ type: 'config-set', key: 'activeSlotId', value: slot.id });
      fire({ type: 'config-set', key: 'accountSize', value: slot.size });
      fire({ type: 'config-set', key: 'mode', value: slot.stage });
      return new Promise(function (r) { setTimeout(r, 600); }); },
    acctFresh: function (slotId) { var self = this;
      return request({ type: 'data-wipe-account', slotId: slotId }).then(function () {
        fire({ type: 'config-set', key: 'acctBucket__' + slotId, value: null });
        // These are the ACTIVE account's figures: resetting another account must not clear them.
        if (slotId === window.PP_SLOT) ['balance', 'profit', 'evalFloor', 'fundedFloor', 'evalTarget', 'evalDayCap', 'evalDayStop'].forEach(function (k) { fire({ type: 'config-set', key: k, value: null }); });
        return self.acctUpdate(slotId, { retired: false, retiredAt: null, retiredBalance: null, startedAt: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) }); }); },
    // Breach / cleared / payout. Same order as the classic slot actions: archive first,
    // and only then touch anything, so a failed archive leaves the account as it was.
    // data-wipe-account also snapshots the slot folder before removing it.
    _archiveSlot: function (event, row) {
      // 2026-11-03: an account that is not the one being traded is archived from its OWN files on disk,
      // never from the active account's browser data (that mixed two accounts' histories).
      var self = this, own = row.slotId !== window.PP_SLOT;
      var load = function (k) { return request({ type: 'data-load', key: k + '__' + row.slotId }).then(function (r) { return r ? r.data : null; }).catch(function () { return null; }); };
      return Promise.all([load('gr_history'), load('day_trades'), load('balance_ledger')]).then(function (files) { return self._archiveSlotWith(event, row, own, files); });
    },
    _archiveSlotWith: function (event, row, own, files) {
      var cfg = window.PP_CONFIG || {}, bucket = cfg['acctBucket__' + row.slotId] || {}, ls = Object.assign({}, bucket.ls || {});
      if (!own) ACCT_LS_KEYS.forEach(function (k) { try { var v = localStorage.getItem(k); if (v != null) ls[k] = v; } catch (e) {} });
      if (Array.isArray(files[0]) && files[0].length) ls.copilot_gr_history = JSON.stringify(files[0]);
      if (files[1] && typeof files[1] === 'object') ls.copilot_day_trades = JSON.stringify(files[1]);
      if (files[2] && typeof files[2] === 'object') ls.copilot_balance_ledger = JSON.stringify(files[2]);
      var days = own ? (Array.isArray(files[0]) ? files[0] : []) : ((window.PP && PP.days) || []), discs = days.filter(function (d) { return typeof d.disc === 'number'; });
      var record = {
        archivedAt: new Date().toISOString(), event: event, size: String(row.size).toLowerCase(), stage: String(row.stage).toLowerCase(),
        label: (row.name || row.size) + ' ' + row.stage, accountId: null, slotId: row.slotId,
        account: Object.assign({}, bucket.account || {}, { balance: row.balance, floor: row.floor, target: row.target }), ls: ls,
        lessons: { totalDays: days.length, totalTrades: days.reduce(function (a, d) { return a + (d.n || 0); }, 0), avgDisc: discs.length ? Math.round(discs.reduce(function (a, d) { return a + d.disc; }, 0) / discs.length) : null, mistakes: [], positives: [] },
        savedBy: 'PayoutPartner V3'
      };
      return request({ type: 'data-load', key: 'account_archives' }).then(function (r) {
        var list = Array.isArray(r && r.data) ? r.data.slice() : [];
        list.push(record);
        return request({ type: 'data-save', key: 'account_archives', payload: list });
      }).then(function (r) {
        if (!r || r.ok === false) throw new Error('the archive could not be saved, so nothing was changed');
        return record;
      });
    },
    _clearBrowserBucket: function (row) {
      if (row.slotId !== window.PP_SLOT) return;
      ACCT_LS_KEYS.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    },
    acctBreached: function (row) {
      var self = this, evalStage = String(row.stage).toUpperCase() === 'EVAL';
      return self._archiveSlot('breached', row).then(function () { return self.costMarkStatus(row.size, 'blown', row.firm); }).then(function (cost) {
        fire({ type: 'journey-action', action: evalStage ? 'eval-breach' : 'funded-breach', slotId: row.slotId, finalBalance: row.balance });
        return self.acctFresh(row.slotId).then(function () { self._clearBrowserBucket(row); return { cost: cost }; });
      });
    },
    acctCleared: function (row) {
      var self = this;
      return self._archiveSlot('cleared', row).then(function () { return self.costMarkStatus(row.size, 'passed', row.firm); }).then(function (cost) {
        fire({ type: 'journey-action', action: 'eval-cleared', slotId: row.slotId, finalBalance: row.balance, fundedStartBalance: row.start });
        return self.acctFresh(row.slotId).then(function () { return self.acctUpdate(row.slotId, { stage: 'funded' }); }).then(function () {
          self._clearBrowserBucket(row);
          if (row.slotId === window.PP_SLOT) fire({ type: 'config-set', key: 'mode', value: 'funded' });
          return { cost: cost };
        });
      });
    },
    acctPaidOut: function (row, amount) {
      var self = this, slot = ((window.PP_SNAP && window.PP_SNAP.slots) || []).filter(function (x) { return x.id === row.slotId; })[0] || {};
      return self._archiveSlot('payout', row).then(function () { return self.logPayout({ amount: amount, account: row.name }); }).then(function (r) {
        if (!r || r.ok === false) throw new Error((r && r.result) || 'the payout could not be logged');
        return self.costMarkStatus(row.size, 'paid_out', row.firm);
      }).then(function (cost) {
        return self.acctFresh(row.slotId).then(function () { return self.acctUpdate(row.slotId, { stage: 'funded', payoutAt: new Date().toISOString(), payoutCount: (slot.payoutCount || 0) + 1 }); }).then(function () {
          self._clearBrowserBucket(row);
          return { cost: cost };
        });
      });
    },
    acctRebuild: function () { return request({ type: 'account-db-rebuild' }, 60000); },
    load: function (k) { return request({ type: 'data-load', key: k }).then(function (r) { return r ? r.data : null; }); },
    save: function (k, v) { return request({ type: 'data-save', key: k, payload: v }); },
    setConfig: function (key, value) { if (window.PP_CONFIG) window.PP_CONFIG[key] = value; fire({ type: 'config-set', key: key, value: value }); return true; },
    setRules: function (data) { fire({ type: 'rules-set', data: data }); return true; },
    // Checklist: one file per slot (DATA/ck_history__<slot>), keyed by IST date.
    ckLoad: function () { var k = 'ck_history__' + (window.PP_SLOT || 'none');
      return request({ type: 'data-load', key: k }).then(function (r) { return window.ChecklistLogic.ckByDate(r && r.data); }); },
    // Queued: two quick ticks must not both read, then overwrite each other.
    ckSave: function (date, entry) { var k = 'ck_history__' + (window.PP_SLOT || 'none');
      ckQueue = ckQueue.catch(function () {}).then(function () { return request({ type: 'data-load', key: k }); }).then(function (r) {
        return request({ type: 'data-save', key: k, payload: window.ChecklistLogic.ckMerge(r && r.data, date, entry) }); });
      return ckQueue; },
    ckDone: function (record) { fire({ type: 'checklist-done', record: record }); return true; },
    // Publishes today's checklist for the Overview tile and the GO / NO-GO badge.
    ckPublish: function (all) {
      var iso = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), e = (all && all[iso]) || null;
      window.PP_CK_N = e && e.d ? Object.keys(e.d).filter(function (k) { return e.d[k]; }).length : 0;
      window.PP_CK_DONE = !!(e && e.doneAt);
      call(function (u) { if (u.bump) u.bump(); });
    },
    // CSV fallback: paste a broker export to import/reconcile when the live feed is down.
    csvImport: function (text) {
      return request({ type: 'csv-import', text: String(text || '') }).then(function (r) {
        // Auto-debrief: surface the deterministic reconciliation straight into the chat.
        if (r && r.ok && r.debrief) call(function (u) { if (u.debrief) u.debrief(r.debrief); });
        if (r && r.ok) refreshState(); // the import rewrote the ledger — re-sync the left panel
        return r;
      });
    },
    csvExport: function () {
      return this.acctRebuild().then(function (r) {
        if (r && r.csv) {
          var blob = new Blob([r.csv], { type: 'text/csv;charset=utf-8;' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'account_trades.csv'; a.click();
          URL.revokeObjectURL(a.href); return true;
        }
        return false;
      }).catch(function () { return false; });
    },
    markLondon: function () { return fire({ type: 'mark-london-levels' }); },
    markNY: function () { return fire({ type: 'mark-ny-levels' }); },
    markNews: function () { return fire({ type: 'mark-news-times' }); },
    // "Check now" for a chart monitor: asks the server; the answer arrives as engulf-check / fvg-check / po3-monitor-check.
    checkNow: function (kind, tf) {
      var map = { engulf: 'engulf-check-now', fvg: 'fvg-check-now', po3: 'po3-check-now' };
      if (!map[kind]) return false;
      pendingChecks[kind + (kind === 'po3' ? '' : ':' + tf)] = Date.now();
      return fire(kind === 'po3' ? { type: map[kind] } : { type: map[kind], tf: tf });
    },
    // Alignment notes: same store and entry shape as the classic page (mind_log, newest first, 250 max).
    mindAdd: function (text) {
      return request({ type: 'data-load', key: 'mind_log' }).then(function (r) {
        var list = Array.isArray(r && r.data) ? r.data.slice() : [];
        list.unshift({ id: Date.now(), ts: new Date().toISOString(), text: String(text).trim(), kind: 'note' });
        return request({ type: 'data-save', key: 'mind_log', payload: list.slice(0, 250) });
      });
    },
    feedSelfTest: function () { return fire({ type: 'live-feed-selftest-run' }); },
    // Journal note -> the same lifetime trade_journal the classic Journal tab reads (server: journal-add).
    journalAdd: function (text) { return request({ type: 'journal-add', text: text }); },
    markExit: function () { fire({ type: 'exit-mark-chart', reqId: ++nextReq }); return true; },
    // Feedback from inside the desk (2026-11-19) -> the founder's admin list. Resolves with the SERVER's own
    // timestamp ({ at }), which is what the trader is shown, so their acknowledgement and the admin row name the
    // same moment. Rejects when it did not send, so the desk never thanks them for a note that went nowhere.
    sendFeedback: function (kind, message, screen) {
      return request({ type: 'feedback-send', kind: kind, message: message, screen: screen || null });
    },
    // ── Safety controls (same messages the old UI sends; every one is clamped/refused server-side) ──
    setAutonomy: function (who) {
      var mode = (String(who || '').toUpperCase() === 'YOU' || String(who || '').toUpperCase() === 'OFF') ? 'off' : 'assist';
      if (mode === 'assist' && !window.confirm('ASSIST — let the app propose real trades?\n\nWhen a setup fires you get a ticket with entry, stop, target and size. NOTHING is sent to the broker until you approve that specific ticket.\n\nEvery approval and refusal is recorded.')) return true; // declined: nothing to send, and not a connection failure
      // The server answers with autonomy-status; the switch only moves on that reply.
      return fire({ type: 'autonomy-set', mode: mode, by: 'anoop' });
    },
    setSizeCap: function (n) {
      var cap = Math.max(2, Math.min(6, Number(n) || 2));
      var cur = Number(window.PP.dayPlan && window.PP.dayPlan.sizeCap) || cap;
      // Raising the cap gets a deliberate second look. Lowering it never does.
      if (cap > cur) {
        var cl = window.PP.clock, over = cl && cl.ledger.byFlag.filter(function (b) { return b.flag === 'oversize'; })[0];
        var perTrade = over && over.trades ? Math.round(over.pnl / over.trades) : null;
        var cost = perTrade != null && window.ppDaysText ? window.ppDaysText(perTrade) : null;
        var note = perTrade != null ? '\n\nYour oversize trades average ' + (perTrade < 0 ? '−$' : '$') + Math.abs(perTrade) + ' each' + (cost ? ', ' + cost + ' on payout per trade.' : '.') : '';
        if (!window.confirm('Raise the size cap from ' + cur + ' to ' + cap + '?' + note)) return cur;
      }
      if (window.PP.dayPlan) window.PP.dayPlan.sizeCap = cap;
      fire({ type: 'rules-set', data: { sizeCap: cap } });
      return cap;
    },
    guardToggle: function (id) {
      if (id === 'size') { fire({ type: 'oversize-guard-toggle' }); return true; }
      return false; // stop/protection guards are rules.json values, not a runtime toggle
    },
    killTv: function () { fire({ type: 'tv-kill' }); return true; },
    restoreTv: function () { fire({ type: 'tv-restore' }); return true; },
    repairBrokerPanel: function () {
      fire({ type: 'tv-broker-check-now' });
      fire({ type: 'oversize-guard-status' });
      fire({ type: 'position-guards-status' });
      return true;
    },
    confirmTicket: function (t) { if (!t) return false; fire({ type: 'trade-confirm-request', requestId: 'pp-' + Date.now(), sourceVerdictId: t.sourceVerdictId || null, side: t.side, symbol: t.symbol || null, qty: Number(t.size) || 0, stopPrice: t.stopPrice != null ? Number(t.stopPrice) : null, targetPrice: t.targetPrice != null ? Number(t.targetPrice) : null, proposedAtMs: t.proposedAtMs != null ? Number(t.proposedAtMs) : null, proposedPrice: t.proposedPrice != null ? Number(t.proposedPrice) : null }); return true; },

    // Item 1 (odds/risk/sizing): position sizing from a stop — pure server-side
    // compute over rules.json (never a client copy of the limits). Returns
    // contracts, which limit decided the size, and the fees warning.
    sizeTicket: function (t) {
      var q = new URLSearchParams({ symbol: t && t.symbol || '', side: t && t.side || '', entry: t && t.entry, stop: t && t.stop }).toString();
      return fetch('/api/pp-size?' + q, { cache: 'no-store' }).then(function (r) { return r.json(); });
    },

    // Item 2 (odds/risk/sizing): prop risk check — the nine PASS/WARN/BLOCK
    // checks run server-side over the same account state as sizing.
    riskCheck: function (t) {
      var q = new URLSearchParams({ symbol: t && t.symbol || '', side: t && t.side || '', entry: t && t.entry, stop: t && t.stop, target: t && t.target, size: t && t.size }).toString();
      return fetch('/api/pp-risk?' + q, { cache: 'no-store' }).then(function (r) { return r.json(); });
    },

    // ── B1: monitor on/off (same messages the classic Today page sends) ──────
    // X38: the trader's Engulf / FVG timeframes (the server cleans the list and answers with watch-timeframes).
    getWatchTimeframes: function () { return fire({ type: 'watch-timeframes-get' }); },
    setWatchTimeframes: function (engulf, fvg) { return fire({ type: 'watch-timeframes-set', engulf: engulf, fvg: fvg }); },
    // 2026-11-20: one switch per pattern (every chosen timeframe of that kind).
    watchKindToggle: function (kind, on) { return fire({ type: 'watch-kind-toggle', kind: kind, enabled: !!on }); },
    monitorToggle: function (kind, tf, on) {
      var map = { engulf: 'engulf-monitor-toggle', fvg: 'fvg-monitor-toggle', po3: 'po3-monitor-toggle' };
      if (!map[kind]) return false;
      var msg = { type: map[kind] };
      if (kind === 'po3') msg.enabled = !!on; else { msg.tf = tf; msg.enabled = !!on; }
      return fire(msg);
    },
    // ── B2: playbook registry — real rows from router-get, not guessed letters ──
    getRouter: function () { return request({ type: 'router-get' }); },
    registryToggle: function (id, on) { fire({ type: 'registry-toggle', id: id, on: !!on }); return true; },
    registryShadowSet: function (id, shadowOnly) { fire({ type: 'registry-shadow-set', id: id, shadowOnly: !!shadowOnly }); return true; },
    // ── B6: news refresh ───────────────────────────────────────────────────────
    refreshNews: function () { return fire({ type: 'news-refresh' }); },
    // ── B7: chart tools — same messages the classic buttons send ───────────────
    alertsOnSessionLevels: function (kind) { return fire({ type: 'session-levels-alerts-run', kind: kind || 'london' }); },
    runPo3: function (question) {
      var reqId = ++nextReq;
      po3s[reqId] = { acc: '', res: null, rej: null };
      var p = new Promise(function (res, rej) { po3s[reqId].res = res; po3s[reqId].rej = rej; });
      fire({ type: 'ict-po3', question: question || 'Judge the current AMD phase from this live data.', reqId: reqId });
      return p;
    },
    watchlistScan: function () {
      if (window.PPLiveChatSend) { window.PPLiveChatSend('Scan my focus watchlist (make sure it is the active tab in TradingView) — pull it with watchlist_get and give me a compact read per symbol: price, change%, quick bias. This is context only, not a trade instruction.'); return true; }
      return false;
    },
    // ── B9: trade screenshots (per-slot, same store the classic Journal reads) ──
    shotList: function (date) { return request({ type: 'shot-list', slotId: window.PP_SLOT || null, date: date }); },
    shotSave: function (date, base64, ext) { return request({ type: 'shot-save', slotId: window.PP_SLOT || null, date: date, base64: base64, ext: ext }); },
    shotRead: function (file) { return request({ type: 'shot-read', slotId: window.PP_SLOT || null, file: file }); },
    captureShot: function (date) {
      var self = this;
      return request({ type: 'mcp-call', name: 'capture_screenshot', args: { region: 'chart' } }, 30000).then(function (r) {
        var c = r && r.result && r.result.content && r.result.content[0];
        if (!c || !c.data) throw new Error('No screenshot came back from TradingView.');
        var ext = (c.mimeType === 'image/jpeg' ? 'jpg' : 'png');
        return self.shotSave(date, c.data, ext);
      });
    },
    // ── B10: cost (account_fees.json — a lifetime record; read then write, keep meta) ──
    _cost: function () {
      return request({ type: 'data-load', key: 'account_fees' }).then(function (r) {
        var d = r && r.data; if (!d || typeof d !== 'object') d = { meta: {}, fees: [], payouts: [] };
        d.fees = Array.isArray(d.fees) ? d.fees : []; d.payouts = Array.isArray(d.payouts) ? d.payouts : []; d.meta = d.meta || {};
        return d;
      });
    },
    _costSave: function (d) { d.meta = d.meta || {}; d.meta.updated = new Date().toISOString().slice(0, 10); return request({ type: 'data-save', key: 'account_fees', payload: d }); },
    costAddFee: function (f) {
      var self = this; f = f || {};
      var fee = { id: 'fee-' + Date.now(), date: f.date || new Date().toISOString().slice(0, 10), firm: String(f.firm || '—').trim(), size: String(f.size || '—').trim(), ref: String(f.ref || '').trim(), cost: Number.isFinite(Number(f.cost)) ? Number(f.cost) : 0, status: f.status || 'active', confirmed: Number.isFinite(Number(f.cost)), note: '' };
      return self._cost().then(function (d) { d.fees.push(fee); return self._costSave(d).then(function () { return fee; }); });
    },
    costRemoveFee: function (id) { var self = this; return self._cost().then(function (d) { d.fees = d.fees.filter(function (x) { return x.id !== id; }); return self._costSave(d); }); },
    costCycleStatus: function (id) {
      var self = this, order = ['active', 'blown', 'funded', 'passed'];
      return self._cost().then(function (d) { var f = d.fees.filter(function (x) { return x.id === id; })[0]; if (!f) return null; var i = order.indexOf(f.status || 'blown'); f.status = order[(i + 1) % order.length]; return self._costSave(d).then(function () { return f.status; }); });
    },
    costAddPayout: function (p) { var self = this; p = p || {}; var amt = Number(p.amount); if (!isFinite(amt) || amt <= 0) return Promise.reject(new Error('Enter a positive payout amount.')); return self._cost().then(function (d) { d.payouts.push({ date: p.date || new Date().toISOString().slice(0, 10), account: String(p.account || '').trim(), amount: amt }); return self._costSave(d); }); },
    costMarkStatus: function (size, status, firm) {
      var self = this;
      var sizeDigits = String(size || '').replace(/[^0-9]/g, '');
      // From the cards the firm is passed: match it as well, since two accounts can share a size. Unknown (null): mark nothing.
      if (firm === null) return Promise.resolve({ matched: false });
      var firmKey = firm ? String(firm).toLowerCase().split(/\s+/)[0] : null;
      return self._cost().then(function (d) {
        var f = d.fees.filter(function (x) { return String(x.size || '').replace(/[^0-9]/g, '') === sizeDigits && (x.status === 'active' || x.status === 'funded') && (!firmKey || String(x.firm || '').toLowerCase().indexOf(firmKey) === 0); })[0];
        if (!f) return { matched: false };
        f.status = status;
        f.note = (f.note ? f.note + ' · ' : '') + 'Auto-marked ' + String(status).toUpperCase() + ' via V3 on ' + new Date().toISOString().slice(0, 10);
        return self._costSave(d).then(function () { return { matched: true, status: status }; });
      });
    },
    costRemovePayout: function (i) { var self = this; return self._cost().then(function (d) { d.payouts.splice(i, 1); return self._costSave(d); }); },
    // ── B11: remaining app actions (log_fee / log_payout; switch_account by size+mode).
    // set_balance and clear_insights are left as an honest refusal: V3 balance is
    // ledger-derived (no direct config write) and V3 has no localStorage insights. ──
    logFee: function (args) {
      args = args || {};
      var cost = Number(args.cost);
      return this.costAddFee({ date: (args.date && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : undefined, firm: args.firm, size: args.size, cost: isFinite(cost) ? cost : 0 }).then(function () {
        return { ok: true, result: 'Logged fee: ' + (args.firm || '—') + ' ' + (args.size || '') + ' $' + (isFinite(cost) ? cost : '?') + '.' };
      });
    },
    logPayout: function (args) {
      args = args || {};
      var amt = Number(args.amount);
      if (!isFinite(amt) || amt <= 0) return Promise.resolve({ ok: false, result: 'log_payout needs a positive "amount".' });
      return this.costAddPayout({ date: (args.date && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : undefined, account: args.account, amount: amt }).then(function () {
        // Mirror onto the active slot's journey record, as classic log_payout does.
        try { if (window.PP_SLOT) fire({ type: 'journey-action', action: 'funded-payout', slotId: window.PP_SLOT, amount: amt, date: (args.date && /^\d{4}-\d{2}-\d{2}$/.test(args.date)) ? args.date : undefined }); } catch (e) {}
        return { ok: true, result: 'Logged payout of $' + amt + '.' };
      });
    },
    switchAccountBySizeMode: function (size, mode) {
      var self = this;
      return self.acctState().then(function (st) {
        var slots = st.slots || [];
        var want = String(size || '').toUpperCase(), wm = String(mode || '').toLowerCase();
        var m = slots.filter(function (s) { return String(s.size || '').toUpperCase() === want && String(s.stage || '').toLowerCase() === wm; })[0];
        if (!m) return { ok: false, result: 'No ' + want + ' ' + wm + ' slot on file.' };
        return self.acctUse(m).then(function () { return { ok: true, result: 'Switched the open account to ' + want + ' ' + wm.toUpperCase() + '.' }; });
      });
    },
    // ── B13: settings diagnostics — same messages the classic Diagnostics pane sends ──
    testTypesafe: function () { return request({ type: 'typesafe-test' }); },
    checkConsistency: function (opts) { return request(Object.assign({ type: 'typesafe-consistency' }, opts || {}), 120000); },
    answerSweep: function (grid) { return request({ type: 'answer-sweep', grid: grid }); },
    tradovateTest: function () { return request({ type: 'tradovate-test' }); },
    // One reply per request, for the panels in v3-real.jsx.
    ask: function (msg, timeoutMs) { return request(msg, timeoutMs); },
    // B7: same server check as the Classic panel; the ticket still needs Confirm.
    offerTicket: function (t) { return fire(Object.assign({ type: 'panel-order-request' }, t)); },
    bridgeReconnect: function () { return fire({ type: 'mcp-reconnect' }); },
    tradovateRestart: function () { return fire({ type: 'tradovate-restart' }); },
    // H2: seal the account being left, then open a new empty slot and a new journey.
    acctNew: function (row, name) { var self = this, today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      return self._archiveSlot(row.retired ? 'breached' : 'cleared', row).then(function () { return self.acctState(); }).then(function (st) {
        var slots = (st.slots || []).map(function (x) { return Object.assign({}, x); });
        var base = 'a' + today.replace(/[^0-9]/g, ''), id = base, n = 1;
        while (slots.some(function (x) { return x.id === id; })) id = base + '-' + (n++);
        var cur = slots.filter(function (x) { return x.id === row.slotId; })[0];
        if (cur) { cur.closedAt = today; if (!cur.startedAt) cur.startedAt = today; }
        var slot = { id: id, name: name, size: String(row.size).toLowerCase(), stage: String(row.stage).toLowerCase(), startedAt: today, status: 'active' };
        slots.push(slot);
        fire({ type: 'config-set', key: 'acctSlots', value: slots });
        fire({ type: 'journey-action', action: 'start', slotId: id, size: slot.size, startBalance: row.start });
        return self.acctUse(slot).then(function () { return slot; });
      }); },
    // The review streams several messages, so it can't use request().
    postReview: function (cb) {
      if (!ws || ws.readyState !== 1) { cb.error('Not connected to the PayoutPartner server.'); return; }
      var id = ++nextReq; postReviews[id] = cb;
      ws.send(JSON.stringify({ type: 'post-session-review', reqId: id }));
    },

    // End day & save = the old endDay(): immutable dated snapshot + refreshed meta for the active slot.
    endDay: function () {
      return fetch('/api/pp-state', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
        var a = (s.accounts || []).filter(function (x) { return x.active; })[0];
        if (!a) throw new Error('No active account - open the account picker first.');
        var date = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
        var isEval = a.stage !== 'FUNDED';
        var snapshot = {
          date: date,
          account: { slotId: a.slotId, name: a.name, size: a.size.toLowerCase(), stage: isEval ? 'eval' : 'funded', accountId: null },
          closing: { balance: a.balance, floor: a.floor, target: isEval ? a.target : null,
            cushionToFloor: Math.round((a.balance - a.floor) * 100) / 100, toTarget: isEval ? Math.round((a.target - a.balance) * 100) / 100 : null,
            balanceSource: a.balanceSource, ledgerDrift: a.drift },
          today: (s.days || []).filter(function (d) { return d.iso === date; })[0] || null,
          daysLogged: (s.days || []).length, savedAt: new Date().toISOString(), savedBy: 'PayoutPartner V3'
        };
        // B15: read the existing meta and MERGE instead of overwriting, so a partial
        // record can never drop accountId / status / name / size / stage / startBalance.
        return request({ type: 'data-load', key: 'meta__' + a.slotId }).then(function (mr) {
          var existing = (mr && mr.data) || {};
          if (existing.lastEndDay === date) return { path: null, snapshot: snapshot, already: true };
          return request({ type: 'data-end-day', slotId: a.slotId, date: date, payload: snapshot }).then(function (r) {
            var meta = Object.assign({}, existing, {
              slotId: a.slotId, name: a.name || existing.name,
              size: existing.size || a.size.toLowerCase(), stage: existing.stage || (isEval ? 'eval' : 'funded'),
              lastBalance: a.balance, lastFloor: a.floor, target: isEval ? a.target : null,
              lastEndDay: date, updatedAt: new Date().toISOString()
            });
            return request({ type: 'data-save', key: 'meta__' + a.slotId, payload: meta }).then(function () { return { path: r && r.path, snapshot: snapshot }; });
          });
        });
      });
    }
  };
  // N1: V3 chats go into the same archive as Classic, so they can be searched and restored.
  function archiveChat(role, text) {
    if (typeof text !== 'string' || !text) return;
    fire({ type: 'chat-archive-append', batchId: 'v3-' + Date.now(), rows: [{ role: role, text: text, clientTs: Date.now() }] });
  }
  window.PPLiveChat = function (history, cb, mode) {
    if (!ws || ws.readyState !== 1) { cb.error('Not connected to the PayoutPartner server.'); return; }
    var reqId = ++nextReq; chats[reqId] = cb; window.__ppChatReq = reqId;
    var type = mode === 'debate' ? 'debate-chat-send' : mode === 'scalper' ? 'scalper-chat-send' : 'jessi-chat-send';
    var lastAsk = history[history.length - 1];
    if (lastAsk && lastAsk.content) archiveChat('user', lastAsk.content);
    var doneCb = cb.done;
    cb.done = function (text, by, replies) { archiveChat('assistant', text); doneCb.call(cb, text, by, replies); };
    ws.send(JSON.stringify({ type: type, messages: history.slice(-20), reqId: reqId }));
    setTimeout(function () { if (chats[reqId]) { chats[reqId].error('Jessi did not answer within 5 minutes.'); delete chats[reqId]; } }, 300000);
  };
  function connect() {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    // 2026-10-31 (security review): same session-token requirement as the classic
    // page. server.js injects window.__MNQ_SESSION_TOKEN__ into every HTML file it
    // serves, including this one under /live/.
    var tok = (typeof window !== 'undefined' && window.__MNQ_SESSION_TOKEN__) || '';
    ws = new WebSocket(proto + location.host + (tok ? '/?t=' + encodeURIComponent(tok) : '/'));
    ws.onopen = function () {
      setTimeout(function () { request({ type: 'nt8-fix-get' }).then(function (r) { if (r && r.problem) showFix(r); }).catch(function () {}); }, 1500);
      // On open, say in chat which NinjaTrader account the app reads (once per page load).
      setTimeout(function () { request({ type: 'account-radar-get' }).then(function (r) { if (r && !r.none) { window.PP_RADAR = r; try { window.dispatchEvent(new Event('pp-radar')); } catch (e) {} if (r.readingLine) thread({ id: 'radar-reading', title: r.readingLine, tone: 'info' }); if (r.followLine) thread({ id: 'follow-' + r.followAt, title: r.followLine, tone: 'warn' }); (r.missing || []).forEach(function (x) { thread({ id: 'missing-' + x.slotId, title: x.text, tone: 'warn' }); }); } }).catch(function () {}); }, 2500);
      setTimeout(function () { request({ type: 'level-watch-get' }).then(function (r) { if (r && !r.none) { window.PP_LEVELS = r; try { window.dispatchEvent(new Event('pp-levels')); } catch (e) {} } }).catch(function () {}); }, 2000);
      call(function (u) { u.setServer('up'); });
      var ask = function () {
        if (ws.readyState !== 1) return;
        ws.send(JSON.stringify({ type: 'oversize-guard-status' }));
        ws.send(JSON.stringify({ type: 'position-guards-status' }));
      };
      ask(); clearInterval(hb); hb = setInterval(ask, 10000);
      ws.send(JSON.stringify({ type: 'in-trade-get' })); // N4: a reload mid-trade shows the trade straight away
      ws.send(JSON.stringify({ type: 'tv-kill-status-get' })); // N3: the kill state is known on load
      ws.send(JSON.stringify({ type: 'autonomy-get' })); // the YOU / PARTNER switch shows the server's mode, never a local guess
      window.PPLiveAct.ckLoad().then(window.PPLiveAct.ckPublish).catch(function () {}); // the GO badge needs today's checklist before the tab is opened
      request({ type: 'rules-get' }).then(function (r) { window.PP_RULES = (r && r.data) || {}; }).catch(function () {});
      ws.send(JSON.stringify({ type: 'mechanical-check' })); // the Setup block needs a read now, not up to 90 s from now
      // Live price + chart symbol: READ-ONLY MCP tools only (quote_get, chart_get_state), same path as the old UI.
      var mcp = function (name) { if (ws.readyState !== 1) return; var id = ++nextReq; mcpReq[id] = name; ws.send(JSON.stringify({ type: 'mcp-call', name: name, args: {}, reqId: id })); };
      clearInterval(qt); qt = setInterval(function () { mcp('quote_get'); }, 5000); mcp('quote_get');
      clearInterval(cs); cs = setInterval(function () { mcp('chart_get_state'); }, 30000); mcp('chart_get_state');
    };
    ws.onclose = function () {
      clearInterval(hb);
      call(function (u) { u.setServer('down'); u.setFeed('dead'); });
      setTimeout(connect, 3000);
    };
    ws.onmessage = function (e) {
      var m; try { m = JSON.parse(e.data); } catch (_) { return; }
      lastMsgAt = Date.now();
      if (m.type === 'mcp-result' && mcpReq[m.reqId]) {
        var what = mcpReq[m.reqId]; delete mcpReq[m.reqId];
        var r = m.result || {}; if (r && r.content && r.content[0] && r.content[0].text) { try { r = JSON.parse(r.content[0].text); } catch (_) {} }
        if (!m.ok) return;
        if (what === 'quote_get') {
          var px = Number(r.last != null ? r.last : r.price != null ? r.price : r.close);
          // The server names the instrument. A quote for anything else is the app's own
          // brief PO3 swap, and it must not move the price or the label.
          if (r.symbol && window.PP_CHART_ROOT && String(shortSym(r.symbol)).indexOf(window.PP_CHART_ROOT) !== 0) return;
          if (isFinite(px) && px > 0) { call(function (u) { u.setPrice(px); }); exitDrift(px); }
          quoteAge(r.time, r.age_ms != null ? Number(r.age_ms) : (r.success === false && /Connector/.test(r.error || '') ? Infinity : undefined));
        } else if (what === 'chart_get_state') {
          var tf = r.resolution || r.timeframe || r.interval; if (tf) { window.PP_TF = tf; call(function (u) { u.setTf && u.setTf(tf); }); }
        }
        return;
      }
      if (m.reqId && postReviews[m.reqId]) {
        var pr = postReviews[m.reqId];
        if (m.type === 'post-review-status') pr.status(m.phase);
        else if (m.type === 'post-review-token') pr.token(m.text || '');
        else if (m.type === 'post-review-done') { delete postReviews[m.reqId]; pr.done(m.fullText || ''); }
        else if (m.type === 'post-review-error') { delete postReviews[m.reqId]; pr.error(m.message || 'Review failed'); }
        return;
      }
      if (m.reqId && reqs[m.reqId]) { var q = reqs[m.reqId]; delete reqs[m.reqId]; if (m.ok === false || m.error) q.rej(new Error(m.error || 'server refused')); else q.res(m); return; }
      if (m.reqId && chats[m.reqId]) {
        var c = chats[m.reqId];
        if (m.type === 'jessi-chat-token' || m.type === 'scalper-token' || m.type === 'debate-judge-token') { c.token(m.text || ''); return; }
        if (m.type === 'jessi-chat-done' || m.type === 'scalper-done' || m.type === 'debate-judge-done') { c.done(m.fullText || '', m.answeredBy, m.replies); delete chats[m.reqId]; return; }
        if (m.type === 'jessi-chat-fallback' || m.type === 'scalper-fallback') { if (c.fallback) c.fallback(m.from, m.to); return; }
        if (m.type === 'jessi-chat-quota-warn') { if (c.notice) c.notice(m.message); return; }
        if (m.type === 'jessi-chat-tool-start') { if (c.tool) c.tool(m.name); return; }
        if (m.type === 'jessi-chat-tool-done') { if (c.tool) c.tool(null); return; }
        if (m.type === 'jessi-chat-error' || m.type === 'scalper-error' || m.type === 'debate-judge-error') { c.error(m.message || 'Agent error'); delete chats[m.reqId]; return; }
      }
      // B7: Power of 3 analysis stream (ict-po3 -> po3-token / po3-done / po3-error)
      if (m.type === 'po3-token' && po3s[m.reqId]) { po3s[m.reqId].acc += (m.text || ''); return; }
      if (m.type === 'po3-done' && po3s[m.reqId]) { var pd = po3s[m.reqId]; delete po3s[m.reqId]; var pft = m.fullText || pd.acc || ''; call(function (u) { if (u.debrief) u.debrief(pft); }); if (pd.res) pd.res(pft); return; }
      if (m.type === 'po3-error' && po3s[m.reqId]) { var pe = po3s[m.reqId]; delete po3s[m.reqId]; var pem = m.message || 'Power of 3 failed'; call(function (u) { u.notify('⚠ ' + pem, 'warn'); }); if (pe.rej) pe.rej(new Error(pem)); return; }
      // B16: store debate + voice events for Task C to display (no screen yet).
      if (m.type === 'debate-status' || m.type === 'debate-arguments' || m.type === 'debate-refutation') {
        var D = window.PP_DEBATE = window.PP_DEBATE || {}; D[m.type] = m; D.at = Date.now(); return;
      }
      if (m.type === 'tts-result') { window.PP_TTS = m; return; }
      // B2: a registry toggle the server refused (locked gate, unknown id, etc.)
      if (m.type === 'registry-error') { window.PP_REGISTRY_ERROR = m; call(function (u) { u.notify('⚠ ' + (m.message || 'The playbook registry refused that change'), 'warn'); }); return; }
      var MON = window.__ppMon = window.__ppMon || {};
      function monSet(key, label, on, last) { var o = MON[key] || [label, 'off', '—']; o[0] = label; if (on != null) o[1] = on ? 'on' : 'off'; if (last) { o[2] = last; o[4] = Date.now(); } var kp = key.split('-'); o[3] = { kind: kp[0], tf: kp[1] || null }; MON[key] = o; call(function (u) { if (u.bump) u.bump(); });
        monOrder(); }
      // X38: the timeframes are the trader's choice, so the panel orders whatever exists: Engulf longest first, then FVG, Power of 3.
      function monMin(k) { var m = /-(d+)([mh])$/.exec(k); return m ? Number(m[1]) * (m[2] === 'h' ? 60 : 1) : 0; }
      function monOrder() { var rank = { engulf: 0, fvg: 1, po3: 3 };
        window.PP.monitors = Object.keys(MON).sort(function (a, b) { var ra = rank[a.split('-')[0]], rb = rank[b.split('-')[0]]; return ra !== rb ? ra - rb : monMin(b) - monMin(a); }).map(function (k) { return MON[k]; }); }
      if ((m.type === 'engulf-monitor-status' || m.type === 'fvg-monitor-status') && m.removed) { delete MON[m.type.split('-')[0] + '-' + m.tf]; monOrder(); call(function (u) { if (u.bump) u.bump(); }); return; }
      if ((m.type === 'engulf-monitor-status' || m.type === 'fvg-monitor-status') && m.note) alertUser(m.note, 'warn', 'mon-note-' + m.type + m.tf);
      var tfL = function (tf) { return String(tf || '').toUpperCase(); };
      var hhmm = function () { return new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(11, 16); };
      if (m.type === 'engulf-monitor-status') monSet('engulf-' + m.tf, 'Engulf ' + tfL(m.tf), !!m.running);
      if (m.type === 'fvg-monitor-status') monSet('fvg-' + m.tf, 'FVG ' + tfL(m.tf), !!m.running);
      if (m.alwaysOn && m.note) alertUser(m.note, undefined, 'always-on-' + m.type + (m.tf || '')); // the server refuses to switch a watcher off; say so instead of leaving the switch looking broken
      if (m.type === 'po3-monitor-status') monSet('po3', 'Power of 3 monitor', !!m.running);
      if (m.type === 'engulf-signal') { window.PP.lastEngulf = tfL(m.tf) + ' ' + (m.direction || '') + ' ' + (m.time ? String(m.time).slice(11, 16) : hhmm()); monSet('engulf-' + m.tf, 'Engulf ' + tfL(m.tf), true, (m.time || hhmm()) + ' ' + (m.direction || '')); call(function (u) { u.notify('▲ Engulf ' + tfL(m.tf) + ' ' + (m.direction || '') + (m.message ? ' — ' + m.message : '')); }); alertUser('🕯 Engulfing ' + tfL(m.tf) + ' ' + (m.direction || '') + ' formed' + (m.message ? ' — ' + m.message : ''), undefined, 'engulf-signal-' + m.tf); }
      if (m.type === 'fvg-signal') { monSet('fvg-' + m.tf, 'FVG ' + tfL(m.tf), true, (m.gapLow != null ? m.gapLow + '–' + m.gapHigh : '') + ' ' + (m.direction || '')); call(function (u) { u.notify('FVG ' + tfL(m.tf) + ' ' + (m.direction || '') + (m.message ? ' — ' + m.message : '')); }); alertUser('🔲 Fair value gap ' + tfL(m.tf) + ' ' + (m.direction || '') + ' formed' + (m.message ? ' — ' + m.message : ''), undefined, 'fvg-signal-' + m.tf); }
      if (m.type === 'po3-phase-change') monSet('po3', 'Power of 3 monitor', true, m.phase || m.to || '');
      if (m.type === 'htf-status' && m.headline) { window.PP.htf = m; call(function (u) { if (u.bump) u.bump(); }); }
      // Every signal this session, newest first, for the Signals panel.
      if (/^(engulf|fvg)-signal$/.test(m.type || '')) {
        var sigs = window.PP_SIGNALS = window.PP_SIGNALS || [];
        sigs.unshift({ at: Date.now(), kind: m.type.replace('-signal', ''), tf: m.tfLabel || m.tf || '', direction: m.direction || '', price: m.price != null ? m.price : null, setupValid: m.setupValid, validity: m.validity || null, htfBias: m.htfBias || null, againstBias: !!m.againstBias });
        if (sigs.length > 40) sigs.pop();
        call(function (u) { if (u.bump) u.bump(); });
      }
      if (m.type === 'mechanical-analysis') { m.receivedAt = Date.now(); window.PP.mech = m; call(function (u) { if (u.bump) u.bump(); }); }
      switch (m.type) {
        case 'config': window.PP_CONFIG = m.data || {}; if (m.market) window.__ppMarket = m.market; break; // F1: size-words.js reads it
        case 'news-status':
          window.PP_NEWS_BLACKOUT = !!m.inBlackout;
          window.PP.nextNews = m.nextNews || null; window.PP_NEWS_CAL = m.calendar || null;
          call(function (u) { if (u.bump) u.bump(); }); break;
        case 'rules-error': alertUser('⚠ Rule change refused: ' + (m.message || 'no reason given'), 'warn', 'rules-error'); break;
        case 'error': alertUser('⚠ Server: ' + (m.error || 'request refused'), 'warn', 'server-error'); break;
        case 'watchers-status': window.PP_WATCHERS = m.data; call(function (u) { if (u.bump) u.bump(); }); break;
        case 'perf-status': window.PP_PERF = m.data; call(function (u) { if (u.bump) u.bump(); }); break;
        case 'armed-setup': window.PP_ARMED = m.setup || null; call(function (u) { if (u.bump) u.bump(); }); break;
        case 'overnight-scan': window.PP_OVERNIGHT = m; if (m.error) alertUser('⚠ Overnight scan failed: ' + m.error, 'warn', 'overnight'); else call(function (u) { u.notify('Overnight scan finished.'); }); break;
        case 'trading-mode': window.PP_TRADING_MODE = m.mode; call(function (u) { if (u.bump) u.bump(); }); break;
        case 'signal-decision-result': if (window.__ppDecision) { window.__ppDecision(m); window.__ppDecision = null; } break;
        case 'day-coach-note-result': call(function (u) { u.notify(m.ok ? 'Note saved for today’s review.' : '⚠ The note could not be saved.', m.ok ? undefined : 'warn'); }); break;
        // 2026-11-03 Level Watch: the level line, and one card per level reached.
        case 'level-watch': if (!m.none) { window.PP_LEVELS = m; try { window.dispatchEvent(new Event('pp-levels')); } catch (e) {} } break;
        // 2026-11-03 Account Radar: every NinjaTrader account matched to its card, and chat lines.
        case 'account-radar': if (!m.none) { window.PP_RADAR = m; try { window.dispatchEvent(new Event('pp-radar')); } catch (e) {} } break;
        case 'radar-card': thread({ id: m.id, title: m.title, tone: m.tone || 'info' }); break;
        // 2026-11-04 Follow the money: the app switched to the account in a trade. Reload, like a
        // manual switch, so nothing from the old account stays on screen; the line comes back after.
        case 'account-followed': alertUser('⚠ ' + (m.text || 'The app switched to the account you are trading.'), 'warn', 'follow'); setTimeout(function () { location.reload(); }, 1500); break;
        case 'last-exit-read':
          window.PP_EXIT_SERVER = true;
          if (m.none) { window.PP.lastExit = lastExitShape(null); }
          else window.PP.lastExit = { verdict: 'Last exit ' + m.root + ' ' + window.SizeWords.price(m.price) + ' (' + (m.side === 'SHORT' ? 'short' : 'long') + ')', score: m.date + ' ' + m.time + ' IST',
            detail: 'Closed ' + (m.pnl >= 0 ? '+$' : '−$') + Math.abs(m.pnl), money: m.read && m.read.text, tone: m.read && m.read.tone, bias: '', price: m.price, side: m.side, root: m.root,
            pnl: m.pnl, when: String(m.date || '').slice(0, 5) + ' ' + (m.time || ''), sameDay: !!m.sameDay }; // the left panel's short form (2026-11-20)
          call(function (u) { if (u.bump) u.bump(); });
          break;
        case 'level-card': thread({ id: m.id, title: m.title, tone: m.closed ? 'info' : 'warn' }); break;
        case 'chart-instrument':
          var changed = window.PP_CHART_ROOT && m.root && m.root !== window.PP_CHART_ROOT;
          window.PP_CHART_ROOT = m.root; window.PP.chartSymbol = m.symbol;
          call(function (u) { if (u.setInst) u.setInst(m.root); });
          if (changed) {
            window.PP.mech = null; window.PP_ARMED = null; window.PP.htf = null;
            alertUser((m.followed ? '📈 Now reading ' + m.root + ', following your ' + (m.followed === 'position' ? 'open position' : m.followed === 'order' ? 'working order' : 'choice') + '. Price, signals and levels now read ' + m.root + '.'
              : '📈 Chart changed: ' + (m.previous ? shortSym(m.previous) : '') + ' → ' + m.root + '. Price, signals and levels now read ' + m.root + '.') + ((m.notes || []).length ? ' ⚠ ' + m.notes.join('; ') + '.' : ''), (m.notes || []).length ? 'warn' : 'info', 'chart-' + m.root);
            refreshState();
          }
          call(function (u) { if (u.bump) u.bump(); });
          break;
        case 'go-status': window.PP_GO = m; call(function (u) { if (u.bump) u.bump(); }); break;
        case 'rules': if (m.data) window.PP_RULES = m.data; break;
        case 'trade-receipt': if (m.data) {
          var rl = (window.PP_RECEIPTS || []).filter(function (r) { return r.id !== m.data.id; }); rl.unshift(m.data); window.PP_RECEIPTS = rl.slice(0, 10); if (m.kept) window.PP_KEPT = m.kept;
          var fails = (m.data.checks || []).filter(function (c) { return c.ok === false; }).length;
          alertUser('🧾 ' + m.data.headline + (fails ? ' · ' + fails + ' rule' + (fails === 1 ? '' : 's') + ' missed' : ' · every rule kept'), fails ? 'warn' : undefined, 'receipt');
          window.dispatchEvent(new CustomEvent('pp-receipt', { detail: m.data })); call(function (u) { if (u.bump) u.bump(); });
          // 2026-11-03 Session Thread: the receipt closes this trade's thread in
          // the chat, with its Commit / Edit / Why buttons right there.
          var tr = curTrade || { id: 'trade-' + m.data.closedAt, lines: [], openedAt: null };
          tr.title = 'TRADE · ' + m.data.headline;
          tr.status = 'closed';
          tr.receipt = m.data;
          if (tr.rules && window.PPTradeRules) { tr.rulesSummary = window.PPTradeRules.summary(tr.rules, Date.now()); tr.rules = window.PPTradeRules.settle(tr.rules, {}, Date.now()); }
          thread(tr);
          curTrade = null; lastTradeClosedAt = Date.now();
        } break;
        case 'protection-watch': if (m.message) { var et = m.event && m.event.type, pw = et === 'no-stop' ? ruleEvent({ rule: 'stop' }) : et === 'adds-to-position' ? ruleEvent({ rule: 'adds', size: m.event.size }) : false; alertUser('⚠ ' + m.message, 'warn', 'protect-' + (et || ''), !!pw); window.dispatchEvent(new CustomEvent('pp-protection', { detail: m })); } break;
        case 'protection-state': window.PP_PROTECTION = m.data; break;
        case 'nt8-status': window.PP_NT8_PROBLEM = m.problem || null; showFix(m); call(function (u) { if (u.bump) u.bump(); }); break;
        case 'rulebook': if (m.data && !m.reqId) { window.PP_RULEBOOK_LIVE = m.data; call(function (u) { if (u.bump) u.bump(); }); } break;
        case 'rulebook-daily': thread({ id: m.id, title: m.title, tone: m.tone || 'info', buttons: m.buttons || [] }); break; // once a trading day: keep or change
        case 'autonomy-status': window.PP_AUTONOMY = m; call(function (u) { if (u.setWho) u.setWho(m.mode === 'off' ? 'YOU' : 'PARTNER'); if (u.bump) u.bump(); }); break;
        case 'trade-ticket-suggested': if (window.PP_CLOUD) break; call(function (u) { if (u.setTicket) u.setTicket(m); u.notify('🎫 Trade ticket: ' + String(m.side || '').toUpperCase() + ' ' + m.size + (m.symbol ? ' ' + m.symbol : '') + ' — confirm or dismiss.', 'warn'); }); break;
        case 'mcp-status': call(function (u) { u.setFeed(m.connected ? 'ok' : 'dead'); }); break;
        case 'tv-kill-status': if (m.killed) call(function (u) { u.setFeed('dead'); }); break;
        case 'oversize-guard-status': setGuardFrom('size', m.status); break;
        case 'position-guards-status':
          if (m.guards) { setGuardFrom('stop', m.guards.perTradeStop); setGuardFrom('prot', m.guards.positionProtection); }
          break;
        case 'mechanical-analysis': if (typeof m.price === 'number') call(function (u) { u.setPrice(m.price); }); break;
        case 'in-trade':
          // 2026-11-04 Trade Cockpit: the raw tick (entry, price, stop, target) for the Strip.
          window.PP_IN_TRADE = (!m.state || m.state === 'flat' || m.state === 'none' || !m.size) ? null : m;
          call(function (u) {
            if (!m.state || m.state === 'flat' || m.state === 'none' || !m.size) { u.setInTrade(null); return; }
            u.setInTrade({
              side: (m.side || '').toUpperCase(), qty: m.size, sym: m.symbol || '', entry: Number(m.entry) || (window.PP_LAST_POS && window.PP_LAST_POS.avg) || 0,
              since: m.heldMin != null ? m.heldMin + ' min' + (m.timeStopMin ? ' of ' + m.timeStopMin : '') : '—',
              peakTxt: m.peakR != null ? '+' + m.peakR + 'R' : '—', givebackTxt: m.giveBackR != null ? m.giveBackR + 'R' : '—',
              unreal: m.openPnl != null ? m.openPnl : (window.PP_LAST_POS && isFinite(window.PP_LAST_POS.upnl) ? window.PP_LAST_POS.upnl : null), state: m.stateLabel || m.state || '',
              thesis: [m.stateLabel, m.reason].filter(Boolean).join(' — ')
            });
          });
          break;
        case 'position-event':
          // 2026-11-03 Session Thread: a position opening starts its trade thread
          // in the chat; scales, flips and the close are lines in it. No popups.
          (m.events || []).forEach(function (ev) {
            var txt = String(ev.text || (ev.kind + ' ' + ev.side + ' ' + ev.qty + ' ' + ev.symbol)).replace(/[A-Z_]+:/g, '').replace(/([A-Z]{2,4})1!/g, '$1');
            // Forex: the MT5 ticket is not part of the instrument a trader reads (EURUSD#584893555 -> EURUSD).
            if (window.SizeWords.market() === 'forex') txt = txt.replace(/#\d{6,}/g, '');
            // The title always shows the position as it is now: Long 6 MNQ, not the opening BUY 1 MNQZ6.
            var side = /^(buy|long)/i.test(String(ev.side)) ? 'LONG' : 'SHORT';
            var root = window.SizeWords.symbol(String(ev.symbol || '').replace(/^.*:/, '').replace(/1!$/, '')) || window.SizeWords.defaultSymbol();
            var titleFor = function (q) { return 'TRADE · ' + side + ' ' + q + ' ' + root; };
            // The position read can land just before this message; the card it started is this same trade.
            var same = ev.kind === 'opened' && curTrade && curTrade.fromState && curTrade.status === 'open' && Math.abs((m.at || Date.now()) - curTrade.openedAt) < 60000;
            if (same) { curTrade.title = titleFor(ev.qty); tradeLine(txt); }
            else if (ev.kind === 'opened' || (ev.kind === 'flipped' && !curTrade)) {
              curTrade = { id: 'trade-' + (m.at || Date.now()), title: titleFor(ev.qty), status: 'open', openedAt: m.at || Date.now(), lines: [], popped: {} };
              tradeLine(txt);
            } else {
              if (curTrade && (ev.kind === 'scaled' || ev.kind === 'flipped')) curTrade.title = titleFor(ev.qty);
              if (!tradeLine(txt, ev.kind === 'flipped' ? 'warn' : undefined)) backstage(txt, undefined, 'position-event');
            }
          });
          if ((m.events || []).some(function (ev) { return ev.kind === 'closed' || ev.kind === 'flipped' || ev.kind === 'scaled'; })) refreshState();
          break;
        case 'day-record-updated':
          if (m.sum && typeof m.sum === 'object') call(function (u) { u.setToday(function (d) { return Object.assign({}, d, { pnl: Math.round(m.sum.net != null ? m.sum.net : (m.sum.pnl || 0)), n: (m.rows || []).length }); }); });
          refreshState();
          break;
        case 'tv-broker-account':
          // Arrives every few seconds. The full state is only worth re-reading when something it is built from
          // changed (refresh-key.js has why; the old key re-read it on every poll of every open trade). The live
          // balance moves every tick on futures — it is net liquidation, kept on purpose so "room to floor" shrinks
          // with an open loss — so it is applied straight from this message instead of from a full reload.
          var brokerKey = window.PPRefreshKey ? window.PPRefreshKey.stateKey(m) : [m.balance, m.dayPnl, m.tradesToday].join('|');
          if (brokerKey !== lastBrokerKey) { lastBrokerKey = brokerKey; refreshState(); }
          if (typeof m.balance === 'number' && m.balance !== lastLiveBalance) {
            lastLiveBalance = m.balance;
            call(function (u) { if (u.setAcct) u.setAcct({ balance: m.balance }); });
          }
          // Only trust the broker's day P&L when it is a real broker read (source:'broker') and fresh.
          // The fold's balance-delta (source:'fold', especially maxSize:0) is a phantom - keep the ledger rollup.
          if (typeof m.dayPnl === 'number' && m.dayPnlSource === 'broker' && !m.dayPnlStale) call(function (u) { u.setToday(function (d) { return Object.assign({}, d, { pnl: Math.round(m.dayPnl), n: m.tradeCount || 0 }); }); });
          // 2026-11-20 (position-summary.js): every row, and fields matched by their letters. NinjaTrader names them
          // 'Avg Fill Price' / 'Unrealized P&L', not the TradingView 'Avg fill price' / 'Unrealized PnL' read here
          // before, so on the default platform both came back NaN. Entry only for a single position; P&L summed.
          var rows = m.positions && m.positions.positions;
          window.PP_LAST_POS = window.PPPositionSummary ? window.PPPositionSummary.fromRows(rows)
            : (rows && rows[0] ? { avg: parseFloat(String(rows[0]['Avg fill price'] || '').replace(/,/g, '')), upnl: parseFloat(String(rows[0]['Unrealized PnL'] || '').replace(/[\u2212]/g, '-').replace(/[^0-9.\-]/g, '')) } : null);
          var pos = window.PP_LAST_POS;
          if (pos) call(function (u) { u.setInTrade(function (t) { return t ? Object.assign({}, t, { entry: t.entry || pos.avg, unreal: t.unreal != null ? t.unreal : pos.upnl }) : t; }); });
          if (m.feedDegraded && !window.__ppDegradedWarned) { window.__ppDegradedWarned = true; call(function (u) { u.notify('⚠ Broker feed degraded: ' + (m.dayPnlSource === 'fold' ? 'day P&L comes from balance changes (paper accounts have no P&L table).' : 'some account figures are unreadable.'), 'warn'); }); }
          break;
        case 'positions-unreadable': call(function (u) { u.notify('⚠ Positions table unreadable — the app is NOT assuming you are flat. Check ' + (window.ppFeedName ? window.ppFeedName() : window.SizeWords.platformName()) + '.', 'warn'); }); break;
        case 'oversize-guard': (function (ev) {
          ev = ev || {}; var cap = ev.sizeCap != null ? ev.sizeCap : '?', ob = ev.observed || {}, size = ob.size != null ? ob.size : '?', sym = ob.symbol || '', txt, tone = 'warn';
          if (ev.mode === 'blind') txt = 'SIZE GUARD BLIND — the positions table is unreadable, so size is not being enforced. Check your own size.';
          else if (ev.mode === 'stuck-read') txt = 'SIZE GUARD STUCK — a reducing order was sent but the position still reads ' + size + '. It will not send another. CLOSE THE EXCESS YOURSELF.';
          else if (ev.mode === 'alarm-only') { txt = 'Size ' + size + ' is over your cap of ' + cap + '.' + (ev.action && ev.action.qty ? ' Close ' + ev.action.qty + ' to get back to your cap.' : ''); var row = ruleEvent({ rule: 'size', size: Number(size), cap: Number(cap) }); }
          else if (ev.submitted) { txt = 'SIZE GUARD: reduced ' + size + ' → ' + cap + ' on ' + sym + '.'; tone = undefined; }
          else txt = 'SIZE GUARD TRIED AND FAILED to reduce ' + size + ' on ' + sym + ' — CLOSE THE EXCESS YOURSELF.';
          alertUser('⚠ ' + txt, tone, 'oversize', !!row);
          if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'oversize-guard-status' }));
        })(m.evidence); break;
        case 'per-trade-stop':
          if (m.level === 'blind') alertUser('⚠ PER-TRADE STOP BLIND — unrealised P&L is unreadable, so the -$' + (m.cap != null ? m.cap : '?') + ' per-trade cap is NOT being enforced. Check your own trade.', 'warn', 'pts');
          else { var pr = !m.canAct && ruleEvent({ rule: 'pts', cap: m.cap });
            alertUser('⚠ Per-trade stop: open loss is past -$' + (m.cap != null ? m.cap : '?') + ' on ' + (m.size != null ? m.size : '?') + ' lots' + (m.canAct ? ' — FLATTENING' : '. If it is not working, exit.'), 'warn', 'pts', !!pr); }
          break;
        case 'mistake-pattern': (function () {
          // 2026-11-03 Session Thread: a short message in the trader's terms,
          // with the decision as buttons. The long text (which quotes the
          // owner's own history) goes to Behind the scenes.
          var R = window.PP_RULES || {};
          var SHORT = {
            F1: '2 winning trades today. Your rule: stop at 2 good trades.',
            'F2:consecutive-losses': (m.lossStreak || 2) + ' losses in a row. Your rule: stop for the day.',
            'F2:rapid-reentry': 'Back in before your ' + window.PPLimitText(R, 'cooldownMinutes', function (v) { return v != null ? v : 15; }) + '-minute break ended, after a loss.',
            F3: "Today your average loss is much bigger than your average win.",
            F4: 'Several trades today closed near break-even.',
            F5: "You're trading more, or bigger, since your payout.",
          };
          var text = SHORT[m.pattern + ':' + m.kind] || SHORT[m.pattern] || (m.message ? String(m.message).slice(0, 160) : null);
          if (!text) return;
          if (m.message) backstage('🎯 ' + m.message, 'warn', 'mistake-full');
          var msg = { id: 'pat-' + m.pattern + '-' + Date.now(), title: '✗ ' + text, tone: 'warn', pattern: m.pattern,
            buttons: [{ label: "I'm stopping", act: 'stopping' }, { label: 'Talk it through', act: 'talk', prompt: text + ' Talk it through with me.' }] };
          thread(msg);
          window.PP_ALERTS.push({ at: Date.now(), text: '🎯 ' + text, tone: 'warn', key: 'mistake' });
        })(); break;
        case 'loop-feedback': if (m.text) {
          var posv = m.patternType === 'positive';
          var facts = ['repeat #' + m.count, m.days + ' day' + (m.days === 1 ? '' : 's'), posv ? '$' + Math.abs(Math.round(Number(m.totalGain) || 0)) + ' made' : '$' + Math.abs(Math.round(Number(m.totalCost) || 0)) + ' cost', String(m.trend || '').toUpperCase()].filter(Boolean).join(' · ');
          var head = (posv ? '✓' : '↺') + ' THE LOOP — ' + String(m.label || m.kind || '').toUpperCase();
          alertUser(head + ' · ' + facts, posv ? undefined : 'warn', 'loop');
          call(function (u) { if (u.debrief) u.debrief(head + '\n' + facts + '\n\n' + m.text + (m.degraded ? '\n\n⚠ raw record only — the coaching model was unavailable' : '')); });
        } break;
        case 'position-protection':
          if (!m.canAct && (m.level === 'target' || m.level === 'stop') && ruleEvent({ rule: m.level === 'target' ? 'target' : 'pstop', usd: m.unrealised })) {
            alertUser(m.level === 'target' ? '✓ Target reached +$' + Math.round(Math.abs(m.unrealised || 0)) + '. Pattern 3: lock it in.' : '⚠ Protection stop reached at -$' + Math.round(Math.abs(m.unrealised || 0)) + '. Exit.', m.level === 'target' ? undefined : 'warn', 'position-protection-' + m.level, true);
            break;
          }
          alertUser(m.message || (m.reason ? 'ℹ ' + m.reason : null) || (m.detail ? 'ℹ ' + m.detail : null), 'warn', m.type); break;
        case 'stop-hit': case 'take-profit': case 'panel-repair-failed': case 'panel-repair-escalated': case 'point-value-warning':
          alertUser(m.message || (m.reason ? 'ℹ ' + m.reason : null) || (m.detail ? 'ℹ ' + m.detail : null), 'warn', m.type); break;
        case 'panel-repair-recovered': case 'day-trades-repaired': case 'tv-broker-selfheal': case 'panel-repaired': case 'panel-summary-unsupported': case 'debate-escalation':
          alertUser(m.message || (m.reason ? 'ℹ ' + m.reason : null) || (m.detail ? 'ℹ ' + m.detail : null) || (m.decide ? 'ℹ debate ' + m.decide + ': ' + (m.reason || '') : null), undefined, m.type); break;
        case 'advice-outcome': if (m.line) alertUser(m.line, undefined, 'advice'); break;
        case 'session-alert': alertUser(m.message ? '🔔 ' + m.message : null, 'warn', 'session-alert'); break;
        case 'pnl-cross-check': if (m.ok === false) { var d2 = function (n) { return (Number(n) < 0 ? '-' : '') + '$' + Math.abs(Number(n) || 0).toFixed(2); };
          alertUser('⚠ P&L DISAGREEMENT on ' + m.symbol + ' — the account balance says ' + d2(m.balanceDelta) + ', the fill prices say ' + d2(m.fromFills) + ' (off by ' + d2(m.difference) + '). The guardrail is using the balance figure. Check the broker.', 'warn', 'pnl-x'); } break;
        case 'trade-closed-live': if (Array.isArray(m.trades)) m.trades.forEach(function (t) {
          alertUser('📕 Trade closed — ' + (t.inferred ? 'size not observed' : t.size + ' lot' + (t.size === 1 ? '' : 's')) + ', ' + (t.pnlUnknown ? 'P&L unknown — read it off the broker' : (t.pnl < 0 ? '-$' : '$') + Math.abs(Math.round(t.pnl))) + (t.pnlUnknown || !window.ppDaysText || !window.ppDaysText(t.pnl) ? '' : ' · payout ' + window.ppDaysText(t.pnl)) + ' · day ' + (m.dayPnl < 0 ? '-$' : '$') + Math.abs(Math.round(m.dayPnl || 0)) + ' · trade ' + m.tradeCount, undefined, 'trade-closed'); });
          refreshState(); break;
        case 'auto-end-day-trigger': alertUser('📁 Day cut reached (' + (m.date || 'today') + ') — press "End day & save snapshot" to freeze the day. The V3 screen does not save it for you.', 'warn', 'auto-end-day'); break;
        case 'session-log-failed': alertUser('⚠ A closed trade could NOT be written to today\'s session log (' + (m.reason || 'unknown reason') + '). The record is incomplete — check ' + (m.path || 'the sessions folder') + '.', 'warn', 'slf-' + m.reason); break;
        case 'trade-confirm-result': if (m.success) {
          if (m.verified === false) alertUser('⚠ Order submitted but NOT CONFIRMED: ' + (m.submittedLabel || '') + ' — check the broker panel manually.', 'warn', 'tc');
          else alertUser('✅ Order submitted: ' + (m.submittedLabel || '') + (m.verifyDetail ? ' (' + m.verifyDetail + ')' : ''), undefined, 'tc');
        } else alertUser('❌ Order failed: ' + (m.error || 'no reason given'), 'warn', 'tc'); refreshState(); break;
        case 'trade-confirm-rejected': alertUser('🚫 BLOCKED: ' + (m.reason || 'rejected by the server-side rules check'), 'warn', 'tc'); break;
        case 'engulf-check': case 'fvg-check': case 'po3-monitor-check': {
          var kind = m.type === 'po3-monitor-check' ? 'po3' : m.type.split('-')[0], pk = kind + (kind === 'po3' ? '' : ':' + m.tf);
          if (pendingChecks[pk]) { delete pendingChecks[pk];
            var lbl = kind === 'po3' ? 'Power of 3' : kind.toUpperCase() + ' ' + String(m.tf || '').toUpperCase();
            alertUser(lbl + ' checked now — ' + (m.status || (m.found ? 'a signal was found' + (m.direction ? ' (' + m.direction + ')' : '') : 'no new signal')), /error|offline/i.test(m.status || '') ? 'warn' : undefined, 'check-' + pk); }
        } break;
        case 'watch-timeframes': if (m.error) alertUser('⚠ ' + m.error, 'warn', 'watch-tf'); else window.PP_WATCH_TF = m; call(function (u) { if (u.bump) u.bump(); }); break; // X38
        case 'live-feed-self-test': window.PP_FEEDTEST = m; call(function (u) { if (u.bump) u.bump(); }); break;
        // X39 (2026-11-20): the startup health checks ran on the server but this screen had no case for
        // their reports, so every result was dropped (the old UI printed them in chat). One line when clean;
        // otherwise each failing check with its impact.
        case 'health-protocol-report': case 'feed-protocol-report': (function () {
          var name = m.type === 'health-protocol-report' ? 'System health check' : 'Live feed check';
          if (m.error) { alertUser('⚠ ' + name + ' could not run: ' + m.error, 'warn', m.type); return; }
          var s = m.type === 'health-protocol-report' ? m : (m.after || m.before || {});
          var total = m.type === 'health-protocol-report' ? m.total : (m.checks || []).length;
          var bad = (m.checks || []).filter(function (c) { return c.verdict !== 'pass'; });
          var head = (bad.length ? '⚠ ' : '✅ ') + name + ' (' + (m.trigger || 'startup') + '): ' + (s.passed != null ? s.passed : total - bad.length) + ' of ' + total + ' passed';
          var lines = bad.map(function (c) { return (c.verdict === 'fail' ? 'FAIL' : 'NOT VERIFIED') + ' · ' + c.label + (c.impact ? ': ' + c.impact : ''); });
          (m.rectified || []).forEach(function (r) { if (r && r.label) lines.push('Fixed · ' + r.label + (r.evidence ? ' → ' + r.evidence : '')); });
          alertUser(head + (lines.length ? ' — ' + lines.join(' | ') : ''), bad.length ? 'warn' : undefined, m.type);
        })(); break;
        case 'self-repair': alertUser('🔧 Self-repair: ' + ((m.evidence && m.evidence.what) || m.kind || 'a mismatch was corrected') + (m.evidence && m.evidence.why ? ' (' + m.evidence.why + ')' : ''), undefined, 'self-repair'); break;
        case 'jessi-app-action': (function () {
          var reply = function (r) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'jessi-app-action-result', actionId: m.actionId, ok: r.ok !== false, result: r.result })); };
          var run = function () { runAppAction(m.action, m.args).then(reply); };
          if (!m.ask) { run(); return; }
          // Brains: actions set to ask wait for the trader's yes in the thread.
          var what = ({ end_session: 'end the session', switch_account: 'switch account' + (m.args && m.args.account ? ' to ' + m.args.account : '') })[m.action] || String(m.action).replace(/_/g, ' ');
          thread({ id: 'ask-' + m.actionId, title: 'Jessi wants to ' + what + '. OK?', tone: 'warn', buttons: [
            { label: 'Yes, do it', cb: run, doneText: 'Done: ' + what + '.' },
            { label: 'No', cb: function () { reply({ ok: false, result: (window.PP_CLOUD ? 'The trader' : 'Anoop') + ' said no, so the action was not run.' }); }, doneText: 'Not done.' }] });
        })(); break;
        case 'brains-warning': thread({ title: m.message, tone: 'warn' }); break;
        default:
          // Anything else that sounds like an alarm and carries words must not vanish.
          if (/(alarm|alert|warn|blind|stuck|breach|unprotected|failed|unreadable)/i.test(m.type || '') && (m.message || m.line)) alertUser((m.message || m.line), 'warn', 'generic-' + m.type);
          break;
        case 'guard-unprotected': alertUser(m.message || ('⚠ ' + (m.guard || 'A guard') + ' is ' + (m.mode || 'not protecting')), 'warn', 'gu-' + (m.guard || '')); break;
        // X34: the desk is still waiting for its first read of the session. Said plainly, NOT as a warning — the
        // alarm wording is reserved for a guard that lost an account it had been watching.
        case 'guard-starting-up': alertUser(m.message || 'Size guard is starting up.', 'info', 'gs-' + (m.guard || '')); break;
      }
    };
  }
  // A silent server is also a failure: no message for 60 s = treat the feed as dead.
  setInterval(function () { if (lastMsgAt && Date.now() - lastMsgAt > 60000) call(function (u) { u.setFeed('dead'); }); }, 5000);
  connect();
})();
