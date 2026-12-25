'use strict';
// 2026-11-06 bold round: the day closes itself on the server. End Day used to
// run only inside an open browser tab, so on the live slots it last completed
// 2026-10-25 (s4) and never (s1), and the Post-Session Analyst ran once a month.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dc = require('../day-close');

const slot = (id, tradeDays, closedDays) => ({ id, tradeDays: tradeDays || {}, closedDays: closedDays || [] });
const base = { tradingDay: '2026-11-06', pastCut: true, minutesPastCut: 10, activeSlotId: 's1', activeFlat: 'flat' };

test('after the cut, a slot that traded today and is flat gets closed', () => {
  const due = dc.dueCloses({ ...base, slots: [slot('s1', { '2026-11-06': 4 })] });
  assert.deepEqual(due, [{ slotId: 's1', date: '2026-11-06', today: true, flat: 'proven' }]);
});

test('before the cut nothing for today is closed', () => {
  const due = dc.dueCloses({ ...base, pastCut: false, minutesPastCut: -30, slots: [slot('s1', { '2026-11-06': 4 })] });
  assert.deepEqual(due, []);
});

test('a day with no trades is never closed (no AI call on a no-trade day)', () => {
  assert.deepEqual(dc.dueCloses({ ...base, slots: [slot('s1', { '2026-11-06': 0 })] }), []);
  assert.deepEqual(dc.dueCloses({ ...base, slots: [slot('s1', {})] }), []);
});

test('an open position on the active slot holds the close until flat', () => {
  assert.deepEqual(dc.dueCloses({ ...base, activeFlat: 'open', minutesPastCut: 200, slots: [slot('s1', { '2026-11-06': 4 })] }), []);
});

test('an unreadable position waits 30 minutes, then closes marked unproven', () => {
  const s = [slot('s1', { '2026-11-06': 4 })];
  assert.deepEqual(dc.dueCloses({ ...base, activeFlat: 'unknown', minutesPastCut: 29, slots: s }), []);
  assert.deepEqual(dc.dueCloses({ ...base, activeFlat: 'unknown', minutesPastCut: 30, slots: s }),
    [{ slotId: 's1', date: '2026-11-06', today: true, flat: 'unproven' }]);
});

test('a slot that is not the active one closes without a flat read, marked unproven', () => {
  const due = dc.dueCloses({ ...base, activeFlat: 'open', slots: [slot('s4', { '2026-11-06': 2 })] });
  assert.deepEqual(due, [{ slotId: 's4', date: '2026-11-06', today: true, flat: 'unproven' }]);
});

test('a day already closed (by the app or by hand) is not closed again', () => {
  assert.deepEqual(dc.dueCloses({ ...base, slots: [slot('s1', { '2026-11-06': 4 }, ['2026-11-06'])] }), []);
});

test('a restart catches up the last missed trading day, once, even before the cut', () => {
  const s = [slot('s1', { '2026-11-04': 1, '2026-11-05': 5 })];
  const due = dc.dueCloses({ ...base, pastCut: false, minutesPastCut: -300, slots: s });
  assert.deepEqual(due, [{ slotId: 's1', date: '2026-11-05', today: false, flat: 'proven' }]);
});

test('catch-up reaches back over a weekend (3 days) but not further', () => {
  const mon = { ...base, tradingDay: '2026-11-09', pastCut: false, minutesPastCut: -300 };
  assert.equal(dc.dueCloses({ ...mon, slots: [slot('s1', { '2026-11-06': 3 })] }).length, 1);
  assert.equal(dc.dueCloses({ ...mon, slots: [slot('s1', { '2026-11-05': 3 })] }).length, 0);
});

test('catch-up only looks at the most recent earlier day, never backfills history', () => {
  const s = [slot('s1', { '2026-11-03': 2, '2026-11-04': 2, '2026-11-05': 5 }, ['2026-11-05'])];
  assert.deepEqual(dc.dueCloses({ ...base, pastCut: false, minutesPastCut: -300, slots: s }), []);
});

test('the record has the same shape End Day writes, plus who closed it', () => {
  const rec = dc.buildRecord({
    date: '2026-11-05', slotId: 's4', flat: 'proven', nowIso: '2026-11-05T16:40:00.000Z', dayStop: 400,
    slotInfo: { name: 'paper', size: '50k', stage: 'eval' },
    meta: { startBalance: 50000, target: 53000, accountId: null },
    gr: [{ date: '2026-11-04', n: 6, pnl: 50 }, { date: '2026-11-05', n: 5, pnl: -102.2, disc: 30, wins: 2, losses: 3 }],
    ledger: { '2026-11-04': { net: 50 }, '2026-11-05': { net: -102.2 }, '2026-11-06': { net: 999 } },
  });
  assert.equal(rec.date, '2026-11-05');
  assert.deepEqual(rec.account, { slotId: 's4', name: 'paper', size: '50k', stage: 'eval', accountId: null });
  assert.equal(rec.closing.balance, 49947.8, 'start + every ledger net up to and including the day');
  assert.equal(rec.closing.floor, null, 'the trailing floor is the client\'s to compute; never a stale number');
  assert.equal(rec.closing.target, 53000);
  assert.equal(rec.closing.toTarget, 3052.2);
  assert.equal(rec.today.n, 5);
  assert.equal(rec.daysLogged, 2, 'ledger days on or before the record date');
  assert.equal(rec.dayStop, 400);
  assert.equal(rec.closedBy, 'server');
  assert.equal(rec.flat, 'proven');
  assert.equal(rec.savedAt, '2026-11-05T16:40:00.000Z');
});

test('balance falls back to the slot size when the meta has no start balance', () => {
  const rec = dc.buildRecord({ date: '2026-11-05', slotId: 's1', slotInfo: { size: '25k', stage: 'eval' }, meta: {}, gr: [], ledger: { '2026-11-05': { net: -10 } } });
  assert.equal(rec.closing.balance, 24990);
  assert.equal(rec.today, null);
});

const REPORT = [
  '1. **SESSION SUMMARY** — 5 trades, net -$102.20.',
  '2. **PLAN ADHERENCE** — No A+ cap written before the open. Grade: **FAIL**.',
  '3. **RULE-BY-RULE COMPLIANCE** — ...',
  '7. **NEXT SESSION GUIDANCE**',
  '- **Write the A+ cap (2 contracts) in the checklist before 19:55 IST.** No cap, no trade.',
  '- Stop after the second loss.',
].join('\n');

test('the review gives the plan grade and the first fix for tomorrow', () => {
  assert.deepEqual(dc.extractReview(REPORT), {
    plan: 'FAIL',
    fix: 'Write the A+ cap (2 contracts) in the checklist before 19:55 IST. No cap, no trade.',
  });
});

test('a review without those sections yields nulls, never a guess', () => {
  assert.deepEqual(dc.extractReview('Analyst unavailable.'), { plan: null, fix: null });
  assert.deepEqual(dc.extractReview(''), { plan: null, fix: null });
});

test('a numbered first fix is read too', () => {
  const r = dc.extractReview('PLAN ADHERENCE: PASS\nNEXT SESSION GUIDANCE\n1) Keep size at 2.\n2) Same.');
  assert.deepEqual(r, { plan: 'PASS', fix: 'Keep size at 2.' });
});

// ── Wiring guards ──
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the server runs the close on its own timer and on boot', () => {
  assert.match(server, /const dayClose = require\('\.\/day-close'\)/);
  assert.match(server, /setInterval\(dayCloseTick, 5 \* 60 \* 1000\)/);
  assert.match(server, /dayCloseTick\(\)\.catch/);
});

test('the analyst is shared by the button and the server close, and only runs for the active slot', () => {
  assert.match(server, /async function runPostSessionAnalysis\(/);
  assert.match(server, /handlePostSessionReview[\s\S]{0,400}runPostSessionAnalysis\(/);
  assert.match(server, /d\.slotId === activeId[\s\S]{0,200}runPostSessionAnalysis\(/);
});

test('the server close stamps lastEndDay so the tab\'s own autosave stays a no-op', () => {
  assert.match(server, /function closeOneDay\([\s\S]{0,2500}lastEndDay: d\.date/);
});

test('the server close places nothing and sends no notification', () => {
  const body = server.slice(server.indexOf('function closeOneDay('), server.indexOf('// ── end day close'));
  assert.ok(body.length > 200, 'closeOneDay block found');
  assert.doesNotMatch(body, /telegramBot|handleTradeConfirm|placeOrder|orderGateway|broadcast\(\{ type: 'session-alert'/);
});

test('the latest close is readable at /api/pp-day-close', () => {
  assert.match(server, /url === '\/api\/pp-day-close'/);
});

test('graded advice remembers the day it was graded against', () => {
  const store = fs.readFileSync(path.join(__dirname, '..', 'advice-store.js'), 'utf8');
  assert.match(store, /function markGraded\(dataDir, rec, outcome, gradedDay\)/);
  assert.match(store, /gradedDay: gradedDay \|\| null/);
  assert.match(server, /adviceStore\.markGraded\(DATA_DIR, rec, outcome, today\)/);
});

// ── The Money tab's "Last session" card ──
const UI = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const ui = (f) => fs.readFileSync(path.join(UI, f), 'utf8');

test('Money leads with the Last session card, right under its verdict', () => {
  const t = ui('v3-tabs5.jsx');
  const m = t.slice(t.indexOf('function PPMoneyTab('), t.indexOf('function PPProcessTab('));
  const at = m.indexOf('<PPLastSession/>');
  assert.ok(at > 0, 'card is on the Money tab');
  assert.ok(at > m.indexOf('<PPVerdict id="money"/>') && at < m.indexOf('<PPPayoutClock/>'), 'between the verdict and the payout clock');
  assert.match(ui('Workspace live.html'), /src="v3-last-session\.jsx"/);
});

test('the card reads the close from the server and uses design tokens only', () => {
  const c = ui('v3-last-session.jsx');
  assert.match(c, /fetch\('\/api\/pp-day-close',\{cache:'no-store'\}\)/);
  assert.doesNotMatch(c, /#[0-9a-fA-F]{3,6}\b/, 'tokens only');
  assert.match(c, /Object\.assign\(window,\{PPLastSession/);
});

test('the card shows the day, the numbers, the plan grade, the fix and the advice, and hides the report until asked', () => {
  const c = ui('v3-last-session.jsx');
  for (const s of ['r.today', 'r.dayStop', 'rv.plan', 'rv.fix', 'r.advice', 'Read the full report']) assert.ok(c.includes(s), 'card uses ' + s);
  assert.match(c, /\[open,setOpen\]=React\.useState\(false\)/, 'report closed by default');
  assert.match(c, /if\(!r\)return null/, 'nothing to show, no card');
});
