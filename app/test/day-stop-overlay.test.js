'use strict';
// The full-screen day-stop overlay on the v3 cloud desk (2026-11-24, Anoop chose it; the classic copy, word for word).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const D = require('../day-stop-overlay');

const T = Date.parse('2026-11-24T15:00:00Z');            // trading day 2026-11-24 (CME, 18:00 New York)
const HIT = { account: 'Sim101', day: '2026-11-24', trade_id: 'day:2026-11-24', code: 'day_stop', level: 'hit', text: 'Your day stop of $300 is reached.' };
const CTX = { account: 'Sim101', nowMs: T, dayPnl: -312.4, platform: 'NinjaTrader 8' };

test('the classic copy, word for word, with the trader\'s own platform in place of "Tradovate"', () => {
  const c = D.copyFor(D.onLine(null, HIT, CTX));
  assert.deepStrictEqual(c, {
    title: '⛔ DAILY LOSS STOP',
    reason: 'You have lost $312 against your $300 daily stop. That is the limit you set, so the day ends here.',
    sub: 'You are done trading today. Flatten every position and close NinjaTrader 8. The account you keep is worth more than the trade you skip.',
    placeholder: 'type: i am done', button: 'Acknowledge',
  });
  assert.match(D.copyFor(D.onLine(null, HIT, { ...CTX, platform: 'MetaTrader 5' })).sub, /close MetaTrader 5\./);
  const classic = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(classic.includes("title: '⛔ DAILY LOSS STOP'") && classic.includes("' daily stop. That is the limit you set, so the day ends here.'"), 'same strings as classic stopCopy');
  assert.ok(classic.includes('You are done trading today. Flatten every position and close Tradovate. The account you keep is worth more than the trade you skip.'));
});

test('a desk figure behind the harness never states a loss it cannot show: the reason is the harness line', () => {
  assert.equal(D.copyFor(D.onLine(null, HIT, { ...CTX, dayPnl: -280 })).reason, 'Your day stop of $300 is reached.');
  assert.equal(D.copyFor(D.onLine(null, HIT, { ...CTX, dayPnl: null })).reason, 'Your day stop of $300 is reached.');
});

test('it rises once per account and trading day, only on the hit line for the account the desk reads', () => {
  const s = D.onLine(null, HIT, CTX);
  assert.deepStrictEqual([s.day, s.account, s.stoppedAt, s.acked, s.cap], ['2026-11-24', 'Sim101', T, false, 300]);
  assert.strictEqual(D.onLine(s, HIT, { ...CTX, nowMs: T + 60000 }), s, 'a resend changes nothing');
  assert.strictEqual(D.onLine(null, { ...HIT, level: 'near' }, CTX), null, 'near does not cover the screen');
  assert.strictEqual(D.onLine(null, { ...HIT, code: 'plan_stop' }, CTX), null);
  assert.strictEqual(D.onLine(null, { ...HIT, account: 'APEX-2' }, CTX), null, 'another account than the one read');
  const next = D.onLine({ ...s, acked: true }, { ...HIT, day: '2026-11-25' }, { ...CTX, nowMs: T + 86400000 });
  assert.deepStrictEqual([next.day, next.acked], ['2026-11-25', false], 'a new trading day can rise again');
});

test('locked for the classic pause, then "i am done" acknowledges; acknowledged stays down for that day', () => {
  const s = D.onLine(null, HIT, CTX);
  assert.equal(D.countdownText(s, T + 1000), 'Read this. Acknowledgment unlocks in 7s…');
  assert.deepStrictEqual(D.ack(s, 'i am done', T + 2000).reason, 'still locked');
  assert.deepStrictEqual(D.ack(s, 'ok', T + 9000).reason, 'type: i am done');
  const a = D.ack(s, ' I am done ', T + 9000);
  assert.equal(a.ok, true);
  assert.equal(D.countdownText(s, T + 9000), '');
  assert.equal(D.active(a.state, 'Sim101', T + 10000), false);
  assert.equal(D.active(s, 'Sim101', T + 10000), true);
  assert.equal(D.active(s, 'APEX-2', T + 10000), false, 'only for the account it rose for');
  assert.equal(D.active(s, 'Sim101', Date.parse('2026-11-25T15:00:00Z')), false, 'the next trading day it is down');
});

test('replay: rises on a day_stop hit row, survives a reload and a restart, stays down after acknowledgment', () => {
  let disk = null;                                         // the desk's persisted state (dataSave/dataLoad)
  const save = (s) => { disk = JSON.stringify(s); };
  const restart = () => JSON.parse(disk);
  const lines = [{ ...HIT, code: 'risk', level: 'info', trade_id: 't1' }, { ...HIT, code: 'day_stop', level: 'near', text: 'Down $250 today, close to your $300 stop.' }, HIT];
  let s = null;
  for (const l of lines) s = D.onLine(s, l, CTX);
  save(s);
  assert.equal(D.view(s, 'Sim101', T + 1000).show, true, 'risen');
  assert.equal(D.view(restart(), 'Sim101', T + 5000).show, true, 'a reload (page) or a restart (desk) still shows it');
  assert.equal(D.ack(restart(), 'i am done', T + 5000).ok, false, 'a reload does not restart or skip the pause: still locked at 5 s');
  const a = D.ack(restart(), 'i am done', T + 9000); save(a.state);
  assert.equal(D.view(restart(), 'Sim101', T + 60000).show, false, 'acknowledged, and the restart keeps it down');
  s = restart();
  for (const l of lines) s = D.onLine(s, l, { ...CTX, nowMs: T + 120000 });
  assert.equal(D.view(s, 'Sim101', T + 120000).show, false, 'the same hit row resent later the same day does not raise it again');
});

// ---- the screen (v3 kit), in a minimal DOM ----
function fakeDom() {
  const byId = new Map();
  const mk = (tag) => {
    const e = { tagName: tag, children: [], style: {}, attrs: {}, textContent: '', value: '', disabled: false, parentNode: null, onclick: null, _id: '',
      setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { c.parentNode = this; this.children.push(c); index(c); return c; },
      removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; unindex(c); } };
    Object.defineProperty(e, 'id', { get() { return this._id; }, set(v) { this._id = v; } });
    return e;
  };
  const index = (e) => { if (e.id) byId.set(e.id, e); e.children.forEach(index); };
  const unindex = (e) => { if (e.id) byId.delete(e.id); e.children.forEach(unindex); };
  const body = mk('body');
  return { document: { body, createElement: mk, getElementById: (id) => byId.get(id) || null } };
}
function loadScreen(nowRef) {
  const dom = fakeDom();
  const ctx = { document: dom.document, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, Math, String, Number, Date: class extends Date { static now() { return nowRef.t; } } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'stop-alarm.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'day-stop-overlay-ui.js'), 'utf8'), ctx);
  return ctx;
}

test('the v3 screen: covers the desk with the copy, locked with the countdown, then unlocks; the ack goes to the server', () => {
  const now = { t: T + 1000 };
  const w = loadScreen(now);
  const s = D.onLine(null, HIT, CTX);
  const sent = [];
  assert.equal(w.PPDayStopScreen.show(D.view(s, 'Sim101', now.t), (o) => sent.push(o)), true);
  const g = (id) => w.document.getElementById('pp-daystop-overlay' + id);
  assert.ok(g(''), 'the overlay is on the page');
  assert.deepStrictEqual([g('-title').textContent, g('-reason').textContent], ['⛔ DAILY LOSS STOP', 'You have lost $312 against your $300 daily stop. That is the limit you set, so the day ends here.']);
  assert.equal(g('-countdown').textContent, 'Read this. Acknowledgment unlocks in 7s…');
  assert.deepStrictEqual([g('-ack').disabled, g('-btn').disabled], [true, true]);
  assert.equal(w.PPDayStopScreen._alarm.running, true, 'the alarm starts with it');
  g('-btn').onclick();
  assert.deepStrictEqual(sent, [], 'a locked button sends nothing');
  now.t = T + 8000; w.PPDayStopScreen.refresh(now.t);
  assert.deepStrictEqual([g('-ack').disabled, g('-btn').disabled, g('-countdown').textContent], [false, false, '']);
  g('-ack').value = 'whatever'; g('-btn').onclick();
  assert.deepStrictEqual(sent, [], 'wrong words send nothing');
  g('-ack').value = 'i am done'; g('-btn').onclick();
  assert.equal(JSON.stringify(sent), JSON.stringify([{ type: 'day-stop-ack', text: 'i am done', account: 'Sim101', day: '2026-11-24' }]));
  assert.ok(g(''), 'it stays up until the server says the day is acknowledged');
  const a = D.ack(s, 'i am done', now.t);
  w.PPDayStopScreen.show(D.view(a.state, 'Sim101', now.t));
  assert.equal(g(''), null, 'down');
  assert.equal(w.PPDayStopScreen._alarm.running, false, 'and silent');
});

test('wiring: raised from the harness lines before the seed return, resent to a new page, acked through the server only', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(server, /if \(!Array\.isArray\(lines\)\) return;\n  dayStopFromLines\(lines\);/);
  assert.match(server, /if \(CLOUD_DESK\) \{ const v = dayStopView\(\); if \(v\.show\) send\(ws, \{ type: 'day-stop-overlay', \.\.\.v \}\); \}/);
  assert.match(server, /case 'day-stop-ack': \{[\s\S]{0,200}const r = dayStopOverlay\.ack\(dayStopState, msg\.text, Date\.now\(\)\);/);
  assert.doesNotMatch(server.slice(server.indexOf('const dayStopOverlay = require'), server.indexOf('function harnessOwns()')), /placeMarketOrder|trading_place|flatten\(/, 'warn only');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('/stop-alarm.js') > 0 && html.indexOf('day-stop-overlay-ui.js') > 0 && html.indexOf('day-stop-overlay-ui.js') < html.indexOf('live-ws.js'));
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  assert.match(ws, /case 'day-stop-overlay': if \(window\.PPDayStopScreen\) window\.PPDayStopScreen\.show\(m,/);
  const real = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-real.jsx'), 'utf8');
  assert.match(real, /const S=window\.PP_DAYSTOP_SERVER;if\(S&&S\.state&&S\.state\.day===/, 'the older v3 notice steps aside: never two day-stop screens');
  assert.match(server, /const platform = marketProfile\.profile\(\)\.platformName;/);
});
