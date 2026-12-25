// defaults.js — static reference + SAFE EMPTY defaults for the PayoutPartner workspace.
// Replaces data.js + v2-data.js: there are NO sample numbers anywhere. Dynamic fields are
// overwritten by live-data.js from /api/pp-state; live fields by live-ws.js over the WebSocket.
// Reference content (instruments, firms, basics, faq, partners) is static by design.

// PPLimitText: the page's copy of user-rulebook.js limitText (same map, same rule; the sweep test runs both).
// Here, not in live-ws.js: live-data.js paints the first HUD synchronously, before live-ws.js has loaded.
// 'not set' when the rule's rulebook row is in rules.notSet or its value is an off value (|v| >= 1e8); else fmt(v).
(function () {
  var ROW_OF = {
    sizeCap: 'sizeCap', tradesPerSession: 'tradesPerSession', tradesPerDay: 'tradesPerDay', maxTrades: 'tradesPerDay',
    perTradeMaxLoss: 'perTradeStopUsd', maxHoldSeconds: 'maxHoldMinutes', cooldownMinutes: 'breakMinutes',
    dayStop: 'dayStopUsd', 'dayStop.eval': 'dayStopUsd', 'dayStop.funded': 'dayStopUsd',
    dailyLossTiers: 'dayStopUsd', 'dailyLossTiers.hard': 'dayStopUsd', 'dailyLossTiers.red': 'dayStopUsd', 'dailyLossTiers.yellow': 'dayStopUsd',
    giveback: 'giveback', 'giveback.armAtProfit': 'giveback', armAtProfit: 'giveback'
  };
  function at(o, key) { return String(key).split('.').reduce(function (v, k) { return v == null ? v : v[k]; }, o); }
  function limitText(rules, key, fmt, notSetText) {
    var r = rules || {}, ns = Array.isArray(r.notSet) ? r.notSet : [], v = at(r, key);
    if (ns.indexOf(ROW_OF[key] || key) !== -1 || ns.indexOf(key) !== -1 || (v != null && v !== '' && Math.abs(Number(v)) >= 1e8)) return notSetText != null ? notSetText : 'not set';
    return fmt ? fmt(v) : String(v);
  }
  limitText.ROW_OF = ROW_OF;
  window.PPLimitText = limitText;
})();
// end PPLimitText

window.PP = {
  // ── dynamic (live-data.js fills these; empty until then) ──────────────────
  accounts: [], days: [], journalTrades: [], trades: [],
  today: { pnl: 0, peak: 0, trough: 0, n: 0 },
  cost: [], payouts: [], terms: {}, rules: [], mind: [],
  lifetime: { accounts: 0, days: 0, net: 0, best: '—' },
  family: { elders: [], maru: {}, children: [] },
  dayPlan: {}, lastExit: null, news: [], nextNews: null, broker: null,

  // ── live (live-ws.js feeds these; start blind/empty, never sample) ─────────
  guards: [
    { id: 'size', name: 'Size guard', state: 'blind', detail: 'waiting for the server…' },
    { id: 'stop', name: 'Per-trade stop', state: 'blind', detail: 'waiting for the server…' },
    { id: 'prot', name: 'Protection', state: 'blind', detail: 'waiting for the server…' }
  ],
  feedChecks: [['Chart bridge', 'unknown', 'waiting…'], ['Broker panel', 'unknown', 'waiting…'], ['Bar archive', 'unknown', 'waiting…']],
  monitors: [], inTrade: null, hud: '',
  instrument: { sym: 'MNQ', price: 0, tf: '—' }, // F2: futures instruments, forex instruments replace them

  // ── static reference / config (not fake data) ─────────────────────────────
  instruments: [
    { sym: 'MNQ', name: 'Micro Nasdaq-100', group: 'futures', tick: 0.25, pv: 2, watch: true }, // F2: futures instruments, forex instruments replace them
    { sym: 'MES', name: 'Micro S&P 500', group: 'futures', tick: 0.25, pv: 1.25, watch: true },
    { sym: 'MGC', name: 'Micro Gold', group: 'futures', tick: 0.1, pv: 10, watch: true }, // F2: futures instruments, forex instruments replace them
    { sym: 'NQ', name: 'E-mini Nasdaq-100', group: 'futures', tick: 0.25, pv: 20, watch: false },
    { sym: 'ES', name: 'E-mini S&P 500', group: 'futures', tick: 0.25, pv: 50, watch: false },
    { sym: 'GC', name: 'Gold', group: 'futures', tick: 0.1, pv: 100, watch: false }
  ],
  activeInstrument: 'MNQ', // F2: futures instruments, forex instruments replace them
  assetClass: 'futures',
  split: { recover: 50, next: 30, you: 20 },
  gate: { bodyStreak: 0, need: 10, cooldown: 0 },
  partners: ['Firm A · 50K eval', 'Firm B · 50K eval', 'Firm C · reset deal', 'Data / platform', 'Firm D · 25K eval'],
  firms: [
    { name: 'Apex', type: 'futures', model: '1-step · EOD trailing DD', sizes: '25K–300K', payout: '90% first $25k', note: 'Trailing threshold freezes once you reach starting balance + drawdown.' },
    { name: 'Topstep', type: 'futures', model: '1-step Combine · EOD trailing', sizes: '50K–150K', payout: '100% first $10k', note: 'Consistency rule: no single day > 50% of total profit.' },
    { name: 'Tradeify', type: 'futures', model: 'Instant / 1-step · EOD', sizes: '25K–100K', payout: '90%', note: 'Static and trailing versions.' },
    { name: 'Breakout', type: 'futures', model: '1-step · intraday DD', sizes: '25K–100K', payout: '90%', note: 'No daily loss limit on some plans.' },
    { name: 'FTMO', type: 'forex', model: '2-step Challenge+Verification', sizes: '$10K–$200K', payout: '80–90%', note: 'Forex/CFD. Max daily loss 5%, max loss 10%.' },
    { name: 'The Funded Trader', type: 'forex', model: '1 / 2-step · scaling', sizes: '$25K–$400K', payout: '80–90%', note: 'Forex/CFD. Weekend holding varies by plan.' },
    { name: 'MyForexFunds-style', type: 'forex', model: 'Rapid / Evaluation', sizes: '$10K–$300K', payout: 'up to 90%', note: 'Forex/CFD. Coming to the app later.' }
  ],
  basics: [
    ['Evaluation', 'A paid test. Hit a profit target without breaching the drawdown or daily-loss limits, and you get a funded account.'],
    ['Drawdown', 'The floor your balance may never touch. EOD trailing drawdown moves up with your end-of-day balance until it locks at start+buffer; intraday trails live.'],
    ['Daily loss limit', 'A separate wall that ends your day (not the account) if you lose too much in one session.'],
    ['Profit target', 'The number that clears the eval, fixed by firm and account size.'],
    ['Payout', 'Your share of profit on a funded account. Often 80–90%, with a first-withdrawal minimum and a consistency rule.'],
    ['Consistency rule', 'Many firms void a payout if one day is too large a share of total profit. Steady beats spiky.'],
    ['Reset', 'Paying to restart a failed eval instead of buying a new one.']
  ],
  faq: [
    ['what is an evaluation', 'An evaluation is a paid test from a prop firm. You trade their rules to a profit target without breaching drawdown; pass and you get a funded account. It is the first box in your loop — spend less time here and recover its cost.'],
    ['what is trailing drawdown', 'End-of-day trailing drawdown moves your floor up with each day\'s closing balance until it locks at your starting balance plus the buffer. Intraday trailing moves live with your peak. It is the wall that kills the account — I keep the cushion to it in front of you all day.'],
    ['daily loss limit', 'A separate wall from the drawdown. It pauses your day when you lose too much in one session but does not fail the account. On this app it is the day stop in your left panel.'],
    ['consistency rule', 'Many firms void a payout if a single day is more than ~30–50% of your total profit. It rewards steady days — which is also what Maru rewards.'],
    ['which firm', 'I stay neutral on firms and never pick one for a commission. The Rules tab lists the common futures and forex firms with their models; partner offers, if any, live only on the labelled Partners shelf.'],
    ['forex', 'Forex/CFD prop firms (FTMO, The Funded Trader and similar) work on percentage drawdown instead of a dollar trailing threshold. Support is coming to the app — the Accounts tab already lets you see where it will live.'],
    ['payout', 'A payout is your share of funded profit, usually 80–90%, with a first-withdrawal minimum. Recovery % up top is payouts received against fees spent; at 100% the next account is free.']
  ],

  // ── progression / hard fields (empty until wired; never sample) ────────────
  ticket: { side: "", qty: 0, entry: 0, stop: 0, target: 0, risk: 0, reward: 0, playbook: "" }, playbooks: [["A", "15M engulf at pre-marked zone", true, false], ["B", "London sweep + reclaim", true, true], ["D", "NY open drive", false, true]], framework: [["HTF bias set (4H / 1H)", true], ["Zone pre-marked", true], ["Liquidity taken", false], ["5M confirmation", false], ["Risk inside cap", true]], brief: {}, week: { key: "—", range: "—", verdict: "", kpis: [["Net", "—", ""], ["Days", "—", ""], ["Trades", "—", ""], ["Biggest size", "—", ""], ["Clean days", "—", ""], ["Held fire", "—", ""]], commit: "" }, forensics: { coverage: "", rows: [] }, ladder: [["Rung 1", "2 MNQ", "until +$500 cushion", "2"], ["Rung 2", "3 MNQ", "after +$500", "—"], ["Rung 3", "4 MNQ", "after payout #1", "—"]], roadmap: [["Stage 1 — One Clean Rep", "Day 23 of 30", "Process score ≥ 70 for 10 sessions", "current"], ["Stage 2 — Size the Winner, Not the Ego", "locked", "3 weeks with 0 size breaches", "locked"], ["Stage 3 — Funded Is a Different Sport", "locked", "Body or better 15 of 20 sessions", "locked"]] // futures-history
};