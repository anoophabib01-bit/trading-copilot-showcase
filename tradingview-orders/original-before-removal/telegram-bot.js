'use strict';
// ── Telegram bot bridge ──────────────────────────────────────────────────────
// Self-contained module: read-only requires from server.js's exports passed in
// via init(). Long-polling only (node-telegram-bot-api), no webhook/public URL.
//
// Security model (changed 2026-11-10, security audit): the bot NEVER links
// itself. While `telegramChatId` is empty it only replies to a private chat with
// that chat's own id; the owner pastes the id into Settings, which needs app
// access. Once linked, every update is checked against that id — any other chat
// is silently ignored (no reply at all). Previously the first chat to message the
// bot claimed it, which let a stranger take over remote orders.
//
// KNOWN GAP: daily-loss-tier / pattern warnings currently live entirely in
// renderer/app.js (checkForPatternWarnings), client-side only. This module
// does NOT replicate that heuristic engine — it only pushes engulf-signal
// alerts, which already fire from a single server-side broadcast() call site
// in checkEngulfingSignal(). If Anoop wants daily-loss-tier warnings pushed to
// Telegram too, that logic needs to be ported server-side first; see the
// notify() method below, which is the only push entry point this module has.

let TelegramBot = null;
try {
  TelegramBot = require('node-telegram-bot-api');
} catch (e) {
  // Handled at start() — allows the app to boot even before `npm install`
  // has pulled this dependency in, matching the "must not throw" requirement.
}

const claudeAgent = require('./claude-agent');   // persona + tool schemas only (see _handleChat)
const groqAgent = require('./groq-agent');       // the shared multi-provider transport
const providerChain = require('./provider-chain');
const sessionMgr = require('./session-manager');
const { limitText } = require('./user-rulebook'); // a cloud desk's unset rule reads "not set"
const goGate = require('./core/go-gate'); // the desk's effective day stop, so /rules and the desk cannot disagree

const TELEGRAM_MSG_LIMIT = 4096;

class TelegramBridge {
  constructor() {
    this.bot = null;
    this.cfg = null;          // cached config snapshot, refreshed on each message
    this.chatHistory = [];    // in-memory conversation history, resets on restart
    this.deps = null;         // injected from server.js: see the deps object — includes tgAccountLine/tgLastTrades/tgFlatten/tgPlaceOrder
    this.pending = null;      // a /yes-confirmable action (close or place), with its expiry
  }

  // deps: object of functions/values from server.js so this module never has
  // to require('./server') (would be circular) — see wiring block in server.js.
  start(deps) {
    this.deps = deps;
    const cfg = deps.loadConfig();

    if (!TelegramBot) {
      console.log('⚠ Telegram bot: node-telegram-bot-api not installed — skipping (run npm install)');
      return;
    }

    if (!cfg.telegramBotToken) {
      console.log('⚠ Telegram bot: no token configured — skipping (set one in Settings)');
      return;
    }

    try {
      this.bot = new TelegramBot(cfg.telegramBotToken, { polling: true });
    } catch (e) {
      console.log('⚠ Telegram bot: failed to start —', e.message);
      this.bot = null;
      return;
    }

    this.bot.on('polling_error', (err) => {
      const msg = (err && err.message) || String(err);
      console.error('Telegram polling error:', msg);
      // A 404 here means Telegram rejected the bot token itself (revoked/regenerated
      // via BotFather, or never valid) — every retry will 404 forever, so stop
      // polling after the first one instead of spamming the console indefinitely.
      // Requires: paste a fresh token in Settings > Telegram Bot, then restart the app.
      if (/404/.test(msg)) {
        if (!this._disabledForBadToken) {
          this._disabledForBadToken = true;
          console.error('⚠ Telegram bot: token rejected (404) — polling stopped. Update the token in Settings and restart the app to reconnect.');
          this.stop();
        }
        return;
      }
      // 2026-09-25: a transient network drop (ECONNRESET / EFATAL) can silently
      // kill the long-poll loop, leaving the bot dead until a manual restart —
      // the exact "bot not active" failure that happened before asking it to
      // place an order. Re-arm polling once, debounced, so a phone-network blip
      // can't strand the order path. A 404 is still terminal (handled above).
      if (this.bot && !this._rearmingPoll) {
        this._rearmingPoll = true;
        setTimeout(() => {
          this._rearmingPoll = false;
          if (this.bot && typeof this.bot.isPolling === 'function' && !this.bot.isPolling()) {
            try {
              this.bot.startPolling();
              console.log('✓ Telegram bot: polling re-armed after a transient error.');
            } catch (e) {
              console.error('Telegram re-arm polling failed:', e.message);
            }
          }
        }, 5000);
      }
    });

    this.bot.on('message', (msg) => this._handleMessage(msg).catch(err => {
      console.error('Telegram message handler error:', err.message);
    }));

    console.log('✓ Telegram bot: started (long-polling)');
  }

  stop() {
    if (this.bot) {
      try { this.bot.stopPolling(); } catch {}
      this.bot = null;
    }
  }

  // Push a plain text notification to the linked chat. No-op (silent) if no
  // chat has claimed the bot yet, or if the bot isn't running.
  notify(text) {
    if (!this.bot || !this.deps) return;
    const cfg = this.deps.loadConfig();
    if (!cfg.telegramChatId) return;
    if (cfg.telegramMuted) return;   // 2026-09-25 mute switch — ON by default, /mute or the app toggle silences pushes
    this._sendChunked(cfg.telegramChatId, text).catch(err => {
      console.error('Telegram notify error:', err.message);
    });
  }

  // 2026-08-17: push a chart screenshot alongside a GO verdict — much faster
  // to eyeball on a phone than reading a paragraph. Fails soft to a
  // text-only notify() if the photo send fails for any reason (bad path,
  // Telegram API error) — a GO alert must never go completely missing just
  // because the screenshot step had a problem.
  notifyPhoto(photoPath, caption) {
    if (!this.bot || !this.deps) return;
    const cfg = this.deps.loadConfig();
    if (!cfg.telegramChatId) return;
    if (cfg.telegramMuted) return;   // same mute switch as notify()
    this.bot.sendPhoto(cfg.telegramChatId, photoPath, { caption: (caption || '').slice(0, 1024) })
      .catch((err) => {
        console.error('Telegram notifyPhoto error, falling back to text:', err.message);
        this.notify(caption || '(GO verdict — screenshot failed to send)');
      });
  }

  // ── Internal ────────────────────────────────────────────────────────────
  async _sendChunked(chatId, text) {
    if (!this.bot) return;
    if (!text) return;
    for (let i = 0; i < text.length; i += TELEGRAM_MSG_LIMIT) {
      const chunk = text.slice(i, i + TELEGRAM_MSG_LIMIT);
      await this.bot.sendMessage(chatId, chunk);
    }
  }

  async _handleMessage(msg) {
    const { loadConfig } = this.deps;
    const cfg = loadConfig();
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();

    // ── Unlinked: never link automatically (2026-11-10 security audit) ────
    // This used to save the FIRST chat that messaged the bot as its owner, so a
    // stranger who found the bot username before the owner could take over remote
    // orders, flatten and the account data. Now the bot only tells a private chat
    // its own id; linking happens when the owner pastes that id into Settings,
    // which needs access to the app itself. Groups and service messages get nothing.
    if (!cfg.telegramChatId) {
      if (msg.chat && msg.chat.type === 'private' && text) {
        await this._sendChunked(chatId, `This bot is not linked yet. Your chat id is ${chatId}. `
          + 'To link it, open the app: Settings → Telegram → Chat ID, paste that number, and save.');
      }
      return;
    }

    // ── Reject any chat other than the linked one — silently, no reply ──
    // eslint-disable-next-line eqeqeq
    if (String(cfg.telegramChatId) !== String(chatId)) {
      return;
    }

    if (!text) return;

    if (text.startsWith('/')) {
      await this._handleCommand(chatId, text, cfg);
      return;
    }

    // ── Trade description → confirmable order (2026-09-25) ───────────────
    // "BUY 1 contract MNQ1! stop $300 target $600" is parsed into an order and
    // held for a /yes confirmation — nothing is placed until /yes.
    const order = this._parseTrade(text);
    if (order && (order.stopUsd != null || order.targetUsd != null)) {
      this.pending = { action: 'place', payload: order, at: Date.now() };
      return this._sendChunked(chatId,
        'Order: ' + order.side.toUpperCase() + ' ' + order.size + (order.symbol ? ' ' + order.symbol : '')
        + (order.stopUsd != null ? ' · stop $' + order.stopUsd : '')
        + (order.targetUsd != null ? ' · target $' + order.targetUsd : '')
        + '\nReply /yes to place, /no to cancel.');
    }

    await this._handleChat(chatId, text);
  }

  _parseTrade(text) {
    const s = String(text || '').toLowerCase();
    const side = /\b(long|buy)\b/.test(s) ? 'buy' : /\b(short|sell)\b/.test(s) ? 'sell' : null;
    if (!side) return null;
    const sizeM = s.match(/(\d+)\s*(?:contracts?|lots?|\bcontract\b)/) || s.match(/(\d+)\s*(?:mnq|mgc)/);
    if (!sizeM) return null;
    const sym = /\bmgc\b/.test(s) ? 'MGC' : /\bmnq/.test(s) ? 'MNQ' : null;
    const stopM = s.match(/\bstop(?:loss)?\s*(?:of\s*)?\$?\s*(\d+)/) || s.match(/\bsl\s*\$?\s*(\d+)/);
    const targetM = s.match(/\btarget\s*(?:of\s*)?\$?\s*(\d+)/) || s.match(/\btp\s*\$?\s*(\d+)/);
    return { side, size: Number(sizeM[1]), symbol: sym, stopUsd: stopM ? Number(stopM[1]) : null, targetUsd: targetM ? Number(targetM[1]) : null };
  }

  _cmdClose(chatId) {
    if (!this.deps.tgFlatten) return this._sendChunked(chatId, 'Flatten is not available on this build — restart the app.');
    this.pending = { action: 'close', at: Date.now() };
    return this._sendChunked(chatId, 'I will CLOSE ALL current positions (flatten). Reply /yes to confirm, /no to cancel.');
  }

  async _cmdYes(chatId) {
    if (!this.pending) return this._sendChunked(chatId, 'Nothing pending. Describe a trade or use /close first.');
    const p = this.pending;
    this.pending = null;
    if (Date.now() - p.at > 5 * 60 * 1000) return this._sendChunked(chatId, 'That confirmation expired — please ask again.');
    if (p.action === 'close') {
      const r = await this.deps.tgFlatten();
      return this._sendChunked(chatId, r.ok ? ('✅ ' + r.detail) : ('Refused: ' + r.reason));
    }
    if (p.action === 'place') {
      const r = await this.deps.tgPlaceOrder(p.payload);
      return this._sendChunked(chatId, r.ok ? ('✅ Order placed: ' + r.detail) : ('Refused: ' + r.reason));
    }
    return this._sendChunked(chatId, 'Unknown pending action.');
  }

  _cmdMute(chatId, mute) {
    const cfg = this.deps.loadConfig();
    cfg.telegramMuted = mute;
    this.deps.saveConfig(cfg);
    return this._sendChunked(chatId, mute ? '🔕 Telegram notifications MUTED. /unmute to resume.' : '🔔 Telegram notifications ON.');
  }

  async _handleCommand(chatId, text, cfg) {
    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase().split('@')[0]; // strip @BotName suffix
    const args = parts.slice(1);

    switch (cmd) {
      case '/status':    return this._cmdStatus(chatId, cfg);
      case '/mode':      return this._cmdMode(chatId, args);
      case '/engulf':    return this._cmdEngulf(chatId, args);
      case '/check':     return this._cmdCheck(chatId, args);
      case '/rules':     return this._cmdRules(chatId, cfg);
      case '/trade':     return this._cmdTrade(chatId, args);
      case '/pnl':       return this._sendChunked(chatId, this.deps.tgAccountLine ? this.deps.tgAccountLine() : 'unavailable');
      case '/trades':    return this._sendChunked(chatId, this.deps.tgLastTrades ? this.deps.tgLastTrades(Number(args[0]) || 10) : 'unavailable');
      case '/close':     return this._cmdClose(chatId);
      case '/yes':       return this._cmdYes(chatId);
      case '/no':        this.pending = null; return this._sendChunked(chatId, 'Cancelled.');
      case '/mute':      return this._cmdMute(chatId, true);
      case '/unmute':    return this._cmdMute(chatId, false);
      case '/help':      return this._cmdHelp(chatId);
      case '/start':   return this._sendChunked(chatId, 'PayoutPartner bot is linked and ready. /help for commands.');
      default:
        return this._sendChunked(chatId, 'Unknown command. /help for the list.');
    }
  }

  // ── /status ─────────────────────────────────────────────────────────────
  _cmdStatus(chatId, cfg) {
    const mode = this.deps.getCurrentMode();
    const balance   = cfg.balance !== undefined ? cfg.balance : 50000;
    const profit    = cfg.profit !== undefined ? cfg.profit : 0;
    const fundedFloor     = cfg.fundedFloor     !== undefined ? cfg.fundedFloor     : 48000;
    const evalFloor        = cfg.evalFloor       !== undefined ? cfg.evalFloor       : 49364;
    const evalDayCap        = cfg.evalDayCap      !== undefined ? cfg.evalDayCap      : 1200;
    const evalDayStop       = cfg.evalDayStop     !== undefined ? cfg.evalDayStop     : 400;
    const fundedDayStop     = cfg.fundedDayStop   !== undefined ? cfg.fundedDayStop   : 200;
    const fundedTargetMin   = cfg.fundedTargetMin !== undefined ? cfg.fundedTargetMin : 150;
    const fundedTargetMax   = cfg.fundedTargetMax !== undefined ? cfg.fundedTargetMax : 300;
    const payoutTarget      = cfg.payoutTarget    !== undefined ? cfg.payoutTarget    : 52000;

    const floor  = mode === 'eval' ? evalFloor : fundedFloor;
    const buffer = balance - floor;

    let goNoGo = 'GO';
    const reasons = [];
    if (mode === 'eval' && profit <= -evalDayStop) { goNoGo = 'NO-GO'; reasons.push(`eval day stop -$${evalDayStop} hit`); }
    if (mode === 'funded' && profit <= -fundedDayStop) { goNoGo = 'NO-GO'; reasons.push(`funded hard stop -$${fundedDayStop} hit`); }
    if (mode === 'funded' && profit <= -150 && profit > -fundedDayStop) reasons.push('RED — $150 down, A+ setups only');
    else if (mode === 'funded' && profit <= -100 && profit > -150) reasons.push('YELLOW — $100 down, reassess');

    const lines = [
      `MODE: ${mode.toUpperCase()}`,
      `Balance: $${Number(balance).toLocaleString()}`,
      `Floor: $${Number(floor).toLocaleString()} | Buffer: $${Number(buffer).toLocaleString()}`,
      `Today's P&L: $${profit}`,
      mode === 'eval'
        ? `Day cap: $${evalDayCap} | Day stop: -$${evalDayStop}`
        : `Target: $${fundedTargetMin}-$${fundedTargetMax} | Day stop: -$${fundedDayStop} | Payout target balance: $${Number(payoutTarget).toLocaleString()}`,
      `Verdict: ${goNoGo}${reasons.length ? ' — ' + reasons.join('; ') : ''}`
    ];
    return this._sendChunked(chatId, lines.join('\n'));
  }

  // ── /mode eval|funded ──────────────────────────────────────────────────
  _cmdMode(chatId, args) {
    const m = (args[0] || '').toLowerCase();
    if (m !== 'eval' && m !== 'funded') {
      return this._sendChunked(chatId, 'Usage: /mode eval  or  /mode funded');
    }
    this.deps.setCurrentMode(m);
    return this._sendChunked(chatId, `Mode switched to ${m.toUpperCase()}.`);
  }

  // ── /engulf <1h|30m|15m> <on|off> ──────────────────────────────────────
  _cmdEngulf(chatId, args) {
    const tf = (args[0] || '').toLowerCase();
    const state = (args[1] || '').toLowerCase();
    const { ENGULF_TFS, startEngulfMonitor, stopEngulfMonitor } = this.deps;

    if (!ENGULF_TFS[tf]) {
      return this._sendChunked(chatId, 'Usage: /engulf <1h|30m|15m> <on|off>');
    }
    if (state !== 'on' && state !== 'off') {
      return this._sendChunked(chatId, 'Usage: /engulf <1h|30m|15m> <on|off>');
    }

    if (state === 'on') {
      startEngulfMonitor(tf);
      return this._sendChunked(chatId, `${ENGULF_TFS[tf].label} engulf monitor turned ON.`);
    }
    // 1.2 (decision 2): watchers are always on — 'off' is refused, never honoured.
    return this._sendChunked(chatId, `${ENGULF_TFS[tf].label} engulf watcher is always on — 'off' is not supported.`);
  }

  // ── /check <1h|30m|15m> ─────────────────────────────────────────────────
  async _cmdCheck(chatId, args) {
    const tf = (args[0] || '').toLowerCase();
    const { ENGULF_TFS, checkEngulfingSignal, engulfMonitors } = this.deps;
    if (!ENGULF_TFS[tf]) {
      return this._sendChunked(chatId, 'Usage: /check <1h|30m|15m>');
    }
    await this._sendChunked(chatId, `Checking ${ENGULF_TFS[tf].label}…`);
    await checkEngulfingSignal(tf);
    const mon = engulfMonitors[tf];
    if (mon && mon.lastSignalKey) {
      return this._sendChunked(chatId, `${ENGULF_TFS[tf].label}: last signal bucket ${mon.lastSignalKey}. Check the app for full detail — result also broadcast to browser.`);
    }
    return this._sendChunked(chatId, `${ENGULF_TFS[tf].label}: no signal found.`);
  }

  // ── /rules ──────────────────────────────────────────────────────────────
  // The active rules, when server.js injects them (a cloud desk's carry notSet). Null if unavailable.
  _rules() {
    try { return this.deps && this.deps.getActiveRules ? this.deps.getActiveRules() : null; } catch (e) { return null; }
  }

  _cmdRules(chatId, cfg) {
    const mode = this.deps.getCurrentMode();
    // A cloud desk's rules are the trader's own rulebook, not the summary below (the original trader's numbers).
    const r = this._rules();
    if (r && r.cloudRulebook) {
      return this._sendChunked(chatId, [
        'YOUR RULES (' + (r.tradingMode || 'standard') + '):',
        '- Max size per trade: ' + limitText(r, 'sizeCap'),
        '- Trades per session: ' + limitText(r, 'tradesPerSession'),
        '- Trades per day: ' + limitText(r, 'tradesPerDay'),
        '- Day stop: ' + limitText({ notSet: r.notSet, dayStop: goGate.effectiveDayStop(r, null, mode) }, 'dayStop', (v) => '$' + v),
        '- Per-trade stop: ' + limitText(r, 'perTradeMaxLoss', (v) => '$' + v),
        '- Break after a trade: ' + limitText(r, 'cooldownMinutes', (v) => v + ' min'),
        '- Max time in a trade: ' + limitText(r, 'maxHoldSeconds', (v) => Math.round(v / 60) + ' min'),
      ].join('\n'));
    }
    const summary = mode === 'eval'
      ? [
          'EVAL RULES (summary):',
          '- Profit target $3,000 (balance to $53,000)',
          '- Max Loss Limit $2,000 EOD trailing, locks at $50,100 once balance > $52,100',
          '- Consistency: best day <= 40% of total P&L, cap $1,200/day at the $3,000 target',
          '- Personal daily stop -$400',
          '- Max size 40 micros | Max trades: 3/session, 5/day',
          '- 15-min break mandatory after every trade'
        ]
      : [
          'FUNDED RULES (summary):',
          '- Daily loss tiers: -$100 YELLOW / -$150 RED / -$200 HARD STOP',
          '- Daily target $150-$300, consider stopping at $300',
          '- Max 2 contracts per entry, max 20 trades/day',
          '- One instrument per day (never MNQ + MGC same day)',
          '- Sessions: London 1:30-3:00PM IST (prep/small) + NY 7:00-9:00PM IST (primary)',
          '- 15-min break mandatory after every trade',
          '- Pre-marked 4H zones mandatory before session'
        ];
    return this._sendChunked(chatId, summary.join('\n'));
  }

  // ── /trade long 21050 21030 21090 -50 ─────────────────────────────────
  // format: /trade <direction> <entry> <stop> <target> <pnl> [exit]
  _cmdTrade(chatId, args) {
    if (args.length < 4) {
      return this._sendChunked(chatId,
        'Usage: /trade <long|short> <entry> <stop> <target> <pnl> [exit]\n' +
        'Example: /trade long 21050 21030 21090 -50'
      );
    }
    const [directionRaw, entryRaw, stopRaw, targetRaw, pnlRaw, exitRaw] = args;
    const direction = directionRaw.toLowerCase();
    if (direction !== 'long' && direction !== 'short') {
      return this._sendChunked(chatId, 'Direction must be "long" or "short". Usage: /trade <long|short> <entry> <stop> <target> <pnl> [exit]');
    }
    const entry  = parseFloat(entryRaw);
    const stop   = parseFloat(stopRaw);
    const target = parseFloat(targetRaw);
    const pnl    = parseFloat(pnlRaw);
    const exit   = exitRaw !== undefined ? parseFloat(exitRaw) : undefined;

    if ([entry, stop, target, pnl].some(v => isNaN(v))) {
      return this._sendChunked(chatId, 'Entry, stop, target, and pnl must all be numbers. Usage: /trade <long|short> <entry> <stop> <target> <pnl> [exit]');
    }

    const time = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
    const trade = {
      time,
      direction: direction === 'long' ? 'Long' : 'Short',
      entry, stop, target,
      exit: exit !== undefined && !isNaN(exit) ? exit : undefined,
      pnl,
      breakTaken: false,
      notes: 'logged via Telegram'
    };

    const result = sessionMgr.logTrade(sessionMgr.todayStr(), trade);
    if (this.deps.broadcast) {
      this.deps.broadcast({ type: 'session-trade-logged', reqId: null, data: result });
    }
    return this._sendChunked(chatId, `Logged trade #${result.num} to ${sessionMgr.todayStr()}.md (${trade.direction} ${entry} -> SL ${stop} / TP ${target}, P&L $${pnl}).`);
  }

  // ── /help ───────────────────────────────────────────────────────────────
  _cmdHelp(chatId) {
    const lines = [
      'Commands:',
      '/status - balance, floor, buffer, P&L, GO/NO-GO',
      '/mode eval|funded - switch account mode',
      '/engulf <1h|30m|15m> on - engulf watchers are always on (off not supported)',
      '/check <1h|30m|15m> - run an engulf check now',
      '/rules - current mode rule summary',
      '/trade <long|short> <entry> <stop> <target> <pnl> [exit] - log a trade',
      '/pnl - current balance, day P&L, trade count, size',
      '/trades [n] - last n trades today',
      '/close - close ALL current positions (then /yes)',
      '/mute | /unmute - turn phone notifications off/on',
      '/help - this list',
      '',
      'Describe an order to execute it: "buy 1 MNQ stop $300 target $600", then /yes.',
      'Anything else (no leading /) is sent to the PayoutPartner AI.'
    ];
    return this._sendChunked(chatId, lines.join('\n'));
  }

  // Mirrors renderer/app.js's buildContextMessage() — the browser prepends this
  // fresh before every send so the AI always has live account state. The
  // Telegram side needs the same thing or the AI is answering blind on mode,
  // balance, floor/buffer and today's P&L. Trade count is read from today's
  // session markdown file (same row-count approach session-manager.js's
  // logTrade uses internally) since it isn't in config. GO/NO-GO isn't
  // reconstructable server-side (it's set via the pre-session check flow,
  // which is browser-only) — omitted rather than faked.
  _buildContextMessage() {
    // 2026-09-25: the previous build read stale cfg.balance/profit/fundedFloor/
    // evalFloor and therefore quoted a $48,368 balance, $0 P&L and 2/20 trades
    // on a day the account was $51,023.90 up $69.20 at 2/6. Live context now
    // comes from the server (verified ledger balance, trailing floor, agent-pnl
    // day figure, todayStatus trade count) — the same numbers every other agent
    // surface quotes. server.js injects it as deps.liveContext.
    if (this.deps && typeof this.deps.liveContext === 'function') {
      const live = this.deps.liveContext();
      if (live) return { role: 'user', content: live };
    }
    // Fallback (deps not wired): an honest stub that refuses to invent numbers.
    return {
      role: 'user',
      content: '[LIVE SESSION (via Telegram) — live account numbers unavailable this turn. Call app_get_data("status") before quoting any balance, floor, P&L or trade count.]'
    };
  }

  // ── Free-text chat → AI co-pilot ──────────────────────────────────────
  async _handleChat(chatId, text) {
    this.chatHistory.push({ role: 'user', content: text });
    // Keep history bounded so we don't grow unbounded in memory over a long session.
    if (this.chatHistory.length > 40) this.chatHistory = this.chatHistory.slice(-40);

    const mode = this.deps.getCurrentMode();
    const messages = [this._buildContextMessage(), ...this.chatHistory];

    // 2026-09-02: repointed off claudeAgent.stream() onto the same
    // groqAgent.stream() + primaryProviderModel() path every other agent in
    // this app uses, so DeepSeek serves this call site too.
    //
    // WHY REPOINT A FEATURE ANOOP DOESN'T USE, INSTEAD OF DELETING IT
    // This was the ninth AI call site and the last thing in the app still
    // reaching Anthropic directly through the SDK — every other agent had
    // already moved to the shared transport. Left alone it would have kept the
    // whole @anthropic-ai/sdk dependency alive purely to serve a bridge with
    // no bot token configured, and it would have silently stayed on a provider
    // the rest of the app had abandoned. Repointing is a handful of lines and
    // means "everything runs on one API" is literally true rather than nearly.
    //
    // STILL DORMANT, AND THEREFORE UNVERIFIED: `telegramBotToken` is blank in
    // Anoop's config, so start() never builds a bot and this function is
    // unreachable. That means this path is NOT covered by the Landing 1 smoke
    // test — nothing exercises it. Treat it as untested until a token exists.
    //
    // claude-agent.js is still required above, but only for its persona and
    // tool schemas via _debug — exactly how handleChat in server.js uses it —
    // so there remains one copy of the Claude-path prompt in the codebase.
    // Tool shape is converted Anthropic -> OpenAI here for the same reason it
    // is in handleChat. No toolExecutor is passed, so groq-agent defaults to
    // the TV MCP bridge, which is what claudeAgent.stream() did too.
    const systemPrompt = claudeAgent._debug.buildSystemPrompt(mode, undefined, this._rules());
    // 2026-09-25: the bot answered "last 3 trades" from nothing because it only
    // carried the chart+books tools with no executor, so app-data tools
    // (app_get_data / recall_chat / recall_patterns / diagnose_day) were never
    // offered and chart tools fell through to the raw bridge. Now merge the app
    // read tools (server-injected, app_do excluded) and route every tool through
    // the server's Telegram executor so "last 3 trades" and account questions
    // return LIVE rows, not fabricated numbers.
    const chartBooksTools = claudeAgent._debug.ALL_TOOLS.map(t => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.input_schema }
    }));
    const appTools = (this.deps && Array.isArray(this.deps.appTools)) ? this.deps.appTools : [];
    // 2026-09-25: JESSI_APP_TOOLS already carries search_books (BOOK_TOOLS does
    // too), so a plain concat produced a DUPLICATE "search_books" and DeepSeek
    // rejected the whole request with "Tool names must be unique" (400). Drop
    // any app tool whose name already arrived via ALL_TOOLS.
    const existingNames = new Set(chartBooksTools.map(t => t.function.name));
    const dedupedAppTools = appTools.filter(t => t && t.function && !existingNames.has(t.function.name));
    const chatTools = chartBooksTools.concat(dedupedAppTools);
    const primary = providerChain.primaryProviderModel(this.cfg || {}, false);

    await new Promise((resolve) => {
      let fullText = '';
      groqAgent.stream(messages, systemPrompt, chatTools, {
        provider: primary.provider,
        model: primary.model,
        fallbackChain: providerChain.fallbackChainFor(primary),
        toolExecutor: (this.deps && typeof this.deps.execTool === 'function') ? this.deps.execTool : undefined,
        onToken: () => {}, // Telegram isn't a token-streaming UI — send once on completion
        onToolStart: () => {},
        onToolDone: () => {},
        onDone: async (text) => {
          fullText = text;
          this.chatHistory.push({ role: 'assistant', content: fullText });
          await this._sendChunked(chatId, fullText || '(no response)');
          resolve();
        },
        onError: async (errMsg) => {
          await this._sendChunked(chatId, `Error: ${errMsg}`);
          resolve();
        }
      });
    });
  }
}

const bridge = new TelegramBridge();
module.exports = bridge;
