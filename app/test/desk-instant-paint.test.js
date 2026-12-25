'use strict';
// Stage 3 E6a (2026-11-29): a cloud desk draws its last saved /api/pp-state at once and swaps in live numbers when
// they arrive, saying "not live" until then. The owner's local desk keeps the synchronous load and saves nothing.
// Runs the real live-data.js in a sandbox page.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const SRC = fs.readFileSync(path.join(KIT, 'live-data.js'), 'utf8');
const KEY = 'pp.lastState';

function state(over) {
  return Object.assign({ cloud: true, generatedAt: '2026-11-29T10:00:00Z', accounts: [{ name: 'Apex 50K', active: true, balance: 50000 }],
    today: { pnl: 120, peak: 150, trough: 0, n: 2 }, journalTrades: [{ id: 1 }], journalVersion: 'v1', nt8: { enabled: true, mode: 'nt8' } }, over || {});
}

function page({ host = 'desk-abc.payoutpartner.co', stored = {}, quota = false } = {}) {
  const store = Object.assign({}, stored), ready = [], timers = [], xhrs = [], body = [];
  const el = () => ({ style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, parentNode: null });
  const document = {
    readyState: 'loading',
    addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') ready.push(fn); },
    createElement: el,
    body: { appendChild(b) { b.parentNode = this; body.push(b); }, removeChild(b) { body.splice(body.indexOf(b), 1); b.parentNode = null; } },
  };
  function XMLHttpRequest() { this.headers = {}; xhrs.push(this); }
  XMLHttpRequest.prototype.open = function (m, u, async) { this.url = u; this.async = async !== false; };
  XMLHttpRequest.prototype.send = function () { if (!this.async) { const r = sb.__reply(); this.status = r.status; this.responseText = r.text; } };
  const sb = {
    PP: { instrument: { price: 5 }, accounts: [], guards: [] },
    PPLimitText: () => '3',
    SizeWords: { price: (p) => String(p), platformName: () => 'NinjaTrader' },
    location: { hostname: host },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { if (quota) throw new Error('QuotaExceededError'); store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    document, XMLHttpRequest,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    console: { error() {}, warn() {}, log() {} },
    __reply: () => ({ status: 200, text: JSON.stringify(state({ generatedAt: '2026-11-29T11:00:00Z', today: { pnl: 300, n: 3 } })) }),
  };
  sb.window = sb;
  vm.runInNewContext(SRC, sb);
  const domReady = () => { document.readyState = 'interactive'; ready.splice(0).forEach((f) => f()); };
  const answer = (x, status, s) => { x.status = status; x.responseText = typeof s === 'string' ? s : JSON.stringify(s); x.onload(); };
  return { win: sb, store, xhrs, timers, body, domReady, answer };
}
const banner = (p) => p.body.find((b) => b.attrs['data-pp-saved']);

test("the owner's local desk loads synchronously as before and keeps nothing in the browser", () => {
  const p = page({ host: 'localhost', stored: { [KEY]: JSON.stringify(state()) } });
  assert.strictEqual(p.xhrs.length, 1);
  assert.strictEqual(p.xhrs[0].async, false, 'synchronous load');
  assert.strictEqual(p.win.PP_LIVE, true);
  assert.strictEqual(p.win.PP_CACHED, false);
  assert.strictEqual(p.win.PP.today.pnl, 300, 'live numbers, not the stored copy');
  assert.match(p.win.PP.hud, /^LIVE · /);
  assert.strictEqual(p.store[KEY], JSON.stringify(state()), 'the stored copy is neither read nor rewritten');
});

test('a cloud desk with nothing saved loads synchronously, then saves the live state', () => {
  const p = page();
  assert.strictEqual(p.xhrs[0].async, false);
  assert.strictEqual(p.win.PP_CACHED, false);
  assert.strictEqual(JSON.parse(p.store[KEY]).today.pnl, 300);
});

test('a cloud desk paints its saved numbers at once, marked not live, then swaps in the live ones', () => {
  const p = page({ stored: { [KEY]: JSON.stringify(state()) } });
  assert.strictEqual(p.xhrs.length, 1);
  assert.strictEqual(p.xhrs[0].async, true, 'the page does not wait for the desk');
  assert.strictEqual(p.win.PP_LIVE, true);
  assert.strictEqual(p.win.PP_CACHED, true);
  assert.strictEqual(p.win.PP.today.pnl, 120, 'the saved numbers are on screen');
  assert.match(p.win.PP.hud, /^SAVED · /);
  p.domReady();
  assert.ok(banner(p), 'the not-live banner is up');
  assert.match(banner(p).textContent, /last saved numbers from .*nothing on this screen is live/);
  assert.ok(!p.body.some((b) => /LIVE data/.test(b.title || '')), 'no LIVE badge yet');

  let fresh = null; p.win.PPLiveFresh = (s) => { fresh = s; };
  p.answer(p.xhrs[0], 200, state({ generatedAt: '2026-11-29T11:00:00Z', today: { pnl: 300, n: 3 } }));
  assert.strictEqual(p.win.PP_CACHED, false);
  assert.strictEqual(p.win.PP.today.pnl, 300);
  assert.match(p.win.PP.hud, /^LIVE · /);
  assert.ok(!banner(p), 'banner gone once live numbers land');
  assert.ok(p.body.some((b) => /LIVE data/.test(b.title || '')), 'the LIVE badge appears only now');
  assert.strictEqual(fresh && fresh.today.pnl, 300, 'the screens are told to redraw');
  assert.strictEqual(JSON.parse(p.store[KEY]).today.pnl, 300, 'the saved copy is the newest live state');
});

test('live numbers that land before the page is ready never show the banner', () => {
  const p = page({ stored: { [KEY]: JSON.stringify(state()) } });
  p.answer(p.xhrs[0], 200, state());
  p.domReady();
  assert.ok(!banner(p));
});

test('while the desk does not answer, the saved numbers stay marked not live and it keeps asking', () => {
  const p = page({ stored: { [KEY]: JSON.stringify(state()) } });
  p.domReady();
  for (let i = 0; i < 3; i++) {
    const x = p.xhrs[p.xhrs.length - 1];
    if (i === 1) x.onerror(); else p.answer(x, 502, 'Bad gateway');
    assert.strictEqual(p.timers.length, i + 1, 'a retry is scheduled');
    p.timers[i].fn();
  }
  assert.strictEqual(p.win.PP_CACHED, true);
  assert.match(banner(p).textContent, /not live\. Don.t rely on them\./);
  assert.strictEqual(p.xhrs.length, 4);
});

test('a saved copy from another kind of desk, or a broken one, is ignored', () => {
  for (const stored of [JSON.stringify(state({ cloud: false })), '{not json', JSON.stringify({ cloud: true })]) {
    const p = page({ stored: { [KEY]: stored } });
    assert.strictEqual(p.xhrs[0].async, false, stored);
    assert.strictEqual(p.win.PP_CACHED, false);
  }
});

test('only a cloud desk address reads the saved copy', () => {
  for (const host of ['127.0.0.1', 'payoutpartnerxco', 'notpayoutpartner.co.evil.com', 'up.railway.app.evil.com']) {
    assert.strictEqual(page({ host, stored: { [KEY]: JSON.stringify(state()) } }).win.PP_CACHED, false, host);
  }
  for (const host of ['desk-production-eff5.up.railway.app', 'deskfx-f73e7e90d328.payoutpartner.co']) {
    assert.strictEqual(page({ host, stored: { [KEY]: JSON.stringify(state()) } }).win.PP_CACHED, true, host);
  }
});

test('saving keeps the journal the page holds when a refresh left it out', () => {
  const p = page();
  p.win.PPStateCache.save(state({ journalTrades: undefined, journalUnchanged: true, today: { pnl: 9, n: 1 } }));
  const c = JSON.parse(p.store[KEY]);
  assert.deepStrictEqual(c.journalTrades, [{ id: 1 }]);
  assert.strictEqual(c.journalVersion, 'v1');
  assert.ok(!('journalUnchanged' in c));
  assert.strictEqual(c.today.pnl, 9);
});

test('a state too big for the browser leaves nothing saved, and the desk still opens', () => {
  const p = page({ quota: true, stored: { [KEY]: JSON.stringify(state()) } });
  assert.strictEqual(p.win.PP_CACHED, true);
  p.answer(p.xhrs[0], 200, state());
  assert.ok(!(KEY in p.store), 'the old copy is dropped rather than left behind');
  assert.strictEqual(p.win.PP_LIVE, true);
});

test('the screens mark a saved paint as not live, and live-ws keeps the saved copy fresh', () => {
  assert.match(fs.readFileSync(path.join(KIT, 'v2-shell.jsx'), 'utf8'), /if\(window\.PP_CACHED\)return 'SAVED · NOT LIVE';/);
  assert.match(fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8'), /window\.PP_CACHED\?'Opening ':'Live data loaded for '/);
  const ws = fs.readFileSync(path.join(KIT, 'live-ws.js'), 'utf8');
  assert.match(ws, /window\.PPLiveFresh = applyFresh;/);
  assert.match(ws, /if \(window\.PPStateCache\) window\.PPStateCache\.save\(s\);/);
});
