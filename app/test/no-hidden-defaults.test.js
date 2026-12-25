'use strict';
// Step 1 of the desk-harness design (Anoop, 2026-11-24):
//   1. No hidden cooldown. An unset break (cooldownMinutes 0 or absent) is no break, and every text shows the real
//      minutes, never a literal "15-min". (A cloud desk resolves an unset break to 0, user-rulebook.js applyUnsetOff;
//      `0 || 15` used to turn that into a 15-minute cooldown the trader never set.)
//   2. News is plain information. No "BLACKOUT", "NO-TRADE" or "no entries" wording for news, no red banner for a
//      trade in it, and news never changes the guardrail's state or the checklist's verdict.
// The guardrail block itself runs here (renderer/app.js, in a vm sandbox: test/helpers/guardrail-sandbox.js).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const makeGuardrail = require('./helpers/guardrail-sandbox');

const APP = path.join(__dirname, '..', 'renderer', 'app.js');
const src = fs.readFileSync(APP, 'utf8');
const T0 = Date.parse('2026-11-24T14:30:00Z');

// A small losing day: -36, -2, +62, -26 (closed trades, as the tv-broker-account feed reports them).
const DAY = [[4, -36], [6, -2], [8, 62], [11, -26]];
function play(rules, news) {
  let clock = T0;
  const FakeDate = class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } };
  const g = makeGuardrail(APP, rules, { Date: FakeDate });
  if (news) g.news(news);
  let n = 0, pnl = 0;
  const huds = [];
  for (const [min, p] of DAY) {
    clock = T0 + min * 60000; n++; pnl += p;
    g.feed({ connected: true, tradeCount: n, dayPnl: pnl, maxSize: 1, lastLossTs: p < 0 ? clock : null, positions: [], summary: {} });
    g.render();
    huds.push(g.hud());
  }
  return { g, huds };
}
const NO_TIERS = { yellow: -1e9, red: -1e9, hard: -1e9 };

test('no break rule: no cooldown, no cooldown banner (was a hidden 15 min)', () => {
  for (const cooldownMinutes of [0, undefined, null]) {
    const { g, huds } = play({ sizeCap: 2, cooldownMinutes, tradesPerDay: 10, dailyLossTiers: NO_TIERS });
    assert.ok(huds.every((h) => /CLEAR/.test(h) && !/COOLDOWN/.test(h)), JSON.stringify(huds));
    assert.deepStrictEqual(g.banners.filter((b) => /cooldown/i.test(b[1])), [], String(cooldownMinutes));
  }
});

test('a break rule of 10: the 10 minutes it says, never "15-min"', () => {
  const { g, huds } = play({ sizeCap: 2, cooldownMinutes: 10, tradesPerDay: 10, dailyLossTiers: NO_TIERS });
  assert.match(huds[0], /COOLDOWN 10:00/);
  assert.match(huds[2], /COOLDOWN 8:00/, 'the -2 loss at minute 6 restarted it; two minutes later 8 are left');
  const said = g.banners.map((b) => b[1]);
  assert.ok(said.length && said.every((t) => /10-min/.test(t) && !/15-min/.test(t)), JSON.stringify(said));
});

test('inside a news window: information on the line, never a state, no "no entries" for news', () => {
  const news = { inBlackout: true, activeEvent: { title: 'CPI', country: 'USD', until: '2026-11-24T15:00:00Z' }, upcoming: [] };
  const { g, huds } = play({ sizeCap: 2, cooldownMinutes: 0, tradesPerDay: 10, dailyLossTiers: NO_TIERS }, news);
  assert.ok(huds.every((h) => /CLEAR/.test(h) && /· News now: CPI$/.test(h)), JSON.stringify(huds));
  assert.ok(huds.every((h) => !/BLACKOUT|NO-TRADE/.test(h)));
  assert.deepStrictEqual(g.banners.filter((b) => /news|blackout/i.test(b[1])), []);
});

test('the next red-folder event today is named on the line with its time (IST)', () => {
  const at = T0 + 90 * 60000;   // 16:00 UTC = 21:30 IST
  const { huds } = play({ sizeCap: 2, cooldownMinutes: 0, tradesPerDay: 10, dailyLossTiers: NO_TIERS }, { inBlackout: false, upcoming: [{ title: 'FOMC', ts: at }] });
  assert.match(huds[0], /· News: FOMC at 21:30$/);
});

test('no hidden 15 and no news gating left in the page source', () => {
  assert.doesNotMatch(src, /cooldownMinutes\s*(\|\||\?\?)\s*15/);
  assert.doesNotMatch(src, /15-min (cooldown|break timer)|15-minute break complete/);
  assert.doesNotMatch(src, /NEWS BLACKOUT|NO-TRADE/);
  assert.doesNotMatch(src, /flags\.push\('news'\)/, 'a trade is never graded down for news');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.doesNotMatch(server, /cooldownMinutes\s*\?\?\s*15/);
});

test('prop-risk-check: no break rule is a pass that says so; a set break still blocks inside it, in its own minutes', () => {
  const R = require('../prop-risk-check.js');
  const NOW = Date.UTC(2026, 9, 28, 8, 0);
  const base = { account: { stage: 'eval', start: 50000, maxDrawdown: 2000, dailyNets: [], liveBalance: 50000, todayRealizedPnL: 0, profitEOD: 0 },
    nowMs: NOW, newsWindows: [], ticket: { symbol: 'MNQ', side: 'buy', entry: 21000, stop: 20990, target: 21020, size: 1 },
    today: { tradeCount: 0, lastLossAtMs: NOW - 5 * 60000 } };
  const cool = (rules) => R.checkTicket({ ...base, rules: { perTradeMaxLoss: 300, sizeCap: 4, contracts: { MNQ: { pointValue: 2, tickSize: 0.25 } }, ...rules } }).checks.find((c) => c.id === 'cooldown');
  for (const cooldownMinutes of [0, undefined]) {
    const c = cool({ cooldownMinutes });
    assert.deepStrictEqual([c.status, c.label, c.reason], ['pass', 'Break after a loss', 'no break rule set'], String(cooldownMinutes));
  }
  const c10 = cool({ cooldownMinutes: 10 });
  assert.equal(c10.status, 'block');
  assert.match(c10.reason, /^10-min break after a loss: 5 min left$/);
  assert.equal(c10.label, 'Break after a loss');
});

test('the v3 page (what cloud desks serve) has no hidden 15-minute break either', () => {
  const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
  for (const f of ['live-ws.js', 'v2-left.jsx', 'v3-desk.jsx', 'v3-payout.jsx', 'v3-rail.jsx']) {
    const s = fs.readFileSync(path.join(KIT, f), 'utf8');
    assert.doesNotMatch(s, /cooldownMinutes\)?\s*\?\?\s*15|v != null \? v : 15/, f);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'exit-read.js'), 'utf8'), /cooldownMinutes\)\s*\|\|\s*15/);
});

test('the last-exit read uses the break that is set, never a hidden 15', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.doesNotMatch(server, /cooldownMinutes != null \? rules\.cooldownMinutes : 15/);
  assert.match(server, /const cooldownMinutes = Number\(rules\.cooldownMinutes\) > 0 \? Number\(rules\.cooldownMinutes\) : 0;/);
});
