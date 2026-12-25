'use strict';
/* ── prop-risk-check.test.js (2026-10-28) ──────────────────────────────────
 * Item 2 (Odds/Risk/Sizing). Pins the nine PASS/WARN/BLOCK checks and the
 * verdict aggregation. Offline, no clock/network — recorded bar prices only.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const R = require('../prop-risk-check');

const rules = {
  perTradeMaxLoss: 300,
  sizeCap: 4,
  cushionBufferPct: 0.5,
  commissionPerContractPerSide: 0.95,
  dayStop: { eval: 1000, funded: 200 },
  dailyLossTiers: { yellow: -250, red: -350, hard: -500 },
  contracts: { MNQ: { pointValue: 2, tickSize: 0.25 }, MGC: { pointValue: 10, tickSize: 0.1 } },
  tradesPerDay: 12,
  cooldownMinutes: 15,
  sessionWindowsIST: [
    { name: 'London', startMin: 810, endMin: 900, crossesIstMidnight: false },
    { name: 'NY', startMin: 1140, endMin: 1260, crossesIstMidnight: false },
  ],
};

const account = {
  stage: 'eval', start: 50000, maxDrawdown: 2000, floorLocksAt: 50100,
  dailyNets: [], liveBalance: 50000, todayRealizedPnL: 0, profitEOD: 0,
};

const ticket = { symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990, target: 21020, size: 4 };
const IN_WINDOW = Date.UTC(2026, 9, 28, 8, 0);    // 13:30 IST → istMin 810 (London)
const OUT_WINDOW = Date.UTC(2026, 9, 28, 10, 30);  // 16:00 IST → istMin 960 (outside)

const check = (o) => R.checkTicket({ rules, account, today: { tradeCount: 0 }, nowMs: IN_WINDOW, newsWindows: [], ticket, ...o });

function status(checks, id) { return checks.find((c) => c.id === id).status; }

test('a clean ticket PASSES all nine checks', () => {
  const r = check({});
  assert.equal(r.verdict, 'PASS');
  assert.equal(r.checks.length, 9);
  assert.equal(r.reason, null);
});

test('closing a position is never blocked', () => {
  const r = check({ ticket: { ...ticket, closing: true, size: 99 } });
  assert.equal(r.verdict, 'PASS');
  assert.equal(r.closing, true);
});

test('BLOCK: daily stop remaining is breached by the risk', () => {
  const r = check({ account: { ...account, todayRealizedPnL: -450 } }); // 50 left
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'dailyStop'), 'block');
  assert.match(r.reason, /daily stop/);
});

test('BLOCK: risk exceeds the distance to the floor', () => {
  const r = check({ account: { ...account, liveBalance: 48050 } }); // 50 from floor
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'floor'), 'block');
  assert.match(r.reason, /floor/);
});

test('BLOCK: size exceeds the size cap', () => {
  const r = check({ ticket: { ...ticket, size: 6 } });
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'sizeCap'), 'block');
});

test('BLOCK: size exceeds the scaling tier cap', () => {
  const r = check({
    ticket: { ...ticket, size: 4 },
    rules: { ...rules, scalingTiers: [{ minProfit: 0, maxContracts: 2 }] },
  });
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'scalingTier'), 'block');
});

test('BLOCK: trades per day reached', () => {
  const r = check({ today: { tradeCount: 12 } });
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'tradesPerDay'), 'block');
});

test('BLOCK: 15-minute cooldown after a loss', () => {
  const r = check({ today: { tradeCount: 0, lastLossAtMs: IN_WINDOW - 5 * 60000 } });
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'cooldown'), 'block');
  assert.match(r.reason, /break after a loss/);
});

test('WARN: outside every session window', () => {
  const r = check({ nowMs: OUT_WINDOW });
  assert.equal(r.verdict, 'WARN');
  assert.equal(status(r.checks, 'session'), 'warn');
});

// 2026-11-20 Anoop: news is shown, never judged; taking or skipping a trade around it is the trader's choice.
test('inside a news window is information only: the check passes and names it', () => {
  const r = check({ newsWindows: [{ startMs: IN_WINDOW - 60000, endMs: IN_WINDOW + 60000 }] });
  assert.equal(r.verdict, 'PASS');
  assert.equal(status(r.checks, 'news'), 'pass');
  assert.match(r.checks.find((c) => c.id === 'news' || c.key === 'news').detail || JSON.stringify(r.checks), /information only/);
});

test('WARN: reward:risk below 1:2', () => {
  const r = check({ ticket: { ...ticket, target: 21010 } }); // 10pt reward vs 10pt risk = 1:1
  assert.equal(r.verdict, 'WARN');
  assert.equal(status(r.checks, 'rewardRisk'), 'warn');
});

test('BLOCK beats WARN in the aggregate verdict', () => {
  const r = check({ nowMs: OUT_WINDOW, ticket: { ...ticket, size: 6 } }); // warn session + block size
  assert.equal(r.verdict, 'BLOCK');
  assert.equal(status(r.checks, 'session'), 'warn');
  assert.equal(status(r.checks, 'sizeCap'), 'block');
});

test('format: unknown symbol blocks', () => {
  const r = check({ ticket: { ...ticket, symbol: 'ES' } });
  assert.equal(r.verdict, 'BLOCK');
  assert.match(r.reason, /unknown symbol/);
});

test('format: wrong-side stop blocks', () => {
  assert.equal(check({ ticket: { ...ticket, stop: 21010 } }).verdict, 'BLOCK'); // buy stop above entry
  assert.equal(check({ ticket: { ...ticket, side: 'sell', stop: 20990 } }).verdict, 'BLOCK');
});

test('format: missing entry/stop blocks', () => {
  assert.equal(check({ ticket: { ...ticket, entry: null } }).verdict, 'BLOCK');
});

test('tradeRiskUsd includes slippage and round-trip fees', () => {
  assert.equal(R.tradeRiskUsd(ticket, rules, 1), 89.6);  // 4 × (10×2 + 0.5 + 1.90)
  assert.equal(R.tradeRiskUsd(ticket, rules, 0), 87.6);  // 4 × (20 + 0 + 1.90)
  assert.equal(R.tradeRiskUsd({ ...ticket, size: 1 }, rules, 1), 22.4);
});

test('inSessionWindow handles normal and midnight-crossing windows', () => {
  assert.equal(R.inSessionWindow(810, { startMin: 810, endMin: 900 }), true);
  assert.equal(R.inSessionWindow(960, { startMin: 810, endMin: 900 }), false);
  assert.equal(R.inSessionWindow(30, { startMin: 1380, endMin: 60, crossesIstMidnight: true }), true);
  assert.equal(R.inSessionWindow(700, { startMin: 1380, endMin: 60, crossesIstMidnight: true }), false);
});

test('resolveSeverity: controllable checks read config, fatal checks are always block', () => {
  assert.equal(R.resolveSeverity('SESSION_WINDOW', { riskCheck: { severity: { SESSION_WINDOW: 'block' } } }), 'block');
  assert.equal(R.resolveSeverity('SESSION_WINDOW', { riskCheck: { severity: { SESSION_WINDOW: 'off' } } }), 'off');
  assert.equal(R.resolveSeverity('SESSION_WINDOW', {}), 'warn');   // new-user default
  assert.equal(R.resolveSeverity('SESSION_WINDOW', { riskCheck: { severity: {} } }), 'warn');
  assert.equal(R.resolveSeverity('NEWS_WINDOW', { riskCheck: { severity: { NEWS_WINDOW: 'block' } } }), 'block');
  assert.equal(R.resolveSeverity('DAILY_STOP', {}), 'block');       // fatal — rejects any downgrade (B4)
  assert.equal(R.resolveSeverity('SIZE_CAP', {}), 'block');
  assert.equal(R.resolveSeverity('TRADES_PER_DAY', {}), 'block');
  assert.equal(R.resolveSeverity('COOLDOWN', {}), 'block');
});

test('session severity: off → pass, warn → WARN, block → BLOCK', () => {
  const off = check({ nowMs: OUT_WINDOW, rules: { ...rules, riskCheck: { severity: { SESSION_WINDOW: 'off' } } } });
  assert.equal(status(off.checks, 'session'), 'pass');
  assert.equal(off.verdict, 'PASS');

  const warn = check({ nowMs: OUT_WINDOW, rules: { ...rules, riskCheck: { severity: { SESSION_WINDOW: 'warn' } } } });
  assert.equal(status(warn.checks, 'session'), 'warn');
  assert.equal(warn.verdict, 'WARN');

  const block = check({ nowMs: OUT_WINDOW, rules: { ...rules, riskCheck: { severity: { SESSION_WINDOW: 'block' } } } });
  assert.equal(status(block.checks, 'session'), 'block');
  assert.equal(block.verdict, 'BLOCK');
});

test('an old NEWS_WINDOW severity setting cannot turn news into a warning or a block', () => {
  const nw = [{ startMs: IN_WINDOW - 60000, endMs: IN_WINDOW + 60000 }];
  for (const sev of ['off', 'warn', 'block']) {
    const r = check({ newsWindows: nw, rules: { ...rules, riskCheck: { severity: { NEWS_WINDOW: sev } } } });
    assert.equal(status(r.checks, 'news'), 'pass', sev);
    assert.equal(r.verdict, 'PASS', sev);
  }
});
