'use strict';
// N7 (2026-11-24, Anoop): a broken rule or the day stop coming close raises a banner at the top of the v3 desk, with a
// short chime, once per line; the day stop itself keeps its full-screen screen. Warn only.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../harness-lines');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const line = (o) => ({ account: 'Sim101', day: '2026-11-24', trade_id: 't1', code: 'added_to_loser', level: 'hit', text: 'Added to a position while open trades were down $140.', at: '2026-11-24T15:00:00.000Z', ...o });

test('noticeFor: hits and the day stop coming close; never the day stop itself, info or held lines', () => {
  assert.equal(H.noticeFor(H.cardFor(line(), 'Sim101')), true);
  assert.equal(H.noticeFor(H.cardFor(line({ code: 'day_stop', level: 'near', trade_id: 'day:2026-11-24' }), 'Sim101')), true);
  assert.equal(H.noticeFor(H.cardFor(line({ code: 'day_stop', level: 'hit', trade_id: 'day:2026-11-24' }), 'Sim101')), false, 'the full-screen screen covers it');
  for (const code of ['break', 'held_break', 'held_loser', 'fleet', 'context', 'day', 'missed']) assert.equal(H.noticeFor(H.cardFor(line({ code, level: 'info' }), 'Sim101')), false, code);
  assert.equal(H.noticeFor(null), false);
});

test('never twice: a twinned hit raises nothing until its group is owned (the desk twin speaks); then exactly once', () => {
  const lines = [line({ trade_id: 't2', code: 'size_cap', text: '4 contracts, your cap is 2.' }), line(), line({ trade_id: 'day:2026-11-24', code: 'day_stop', level: 'near', text: 'Down $250 today, close to your $300 stop.' })];
  const notices = (owns, seen) => { const r = H.fold(seen, lines, owns, Date.parse('2026-11-24T15:01:00Z'), 'Sim101'); return { seen: r.seen, n: r.show.filter(H.noticeFor).map((c) => c.code + ':' + c.level) }; };
  assert.deepStrictEqual(notices([], null).n, ['added_to_loser:hit'], 'harnessOwns empty (as shipped): only the code with no desk twin');
  const owned = notices(['size_cap', 'day_stop'], null);
  assert.deepStrictEqual(owned.n, ['size_cap:hit', 'added_to_loser:hit', 'day_stop:near']);
  const disk = JSON.parse(JSON.stringify(owned.seen)); // the desk restarts: its seen keys come back from disk
  assert.deepStrictEqual(notices(['size_cap', 'day_stop'], disk).n, [], 'the same lines on the next pull or after a restart: nothing again');
});

function fakeDom() {
  const byId = new Map();
  const mk = (tag) => {
    const e = { tagName: tag, children: [], attrs: {}, textContent: '', parentNode: null, onclick: null, _id: '',
      setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { c.parentNode = this; this.children.push(c); index(c); return c; },
      removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; unindex(c); } };
    Object.defineProperty(e, 'id', { get() { return this._id; }, set(v) { this._id = v; if (v) byId.set(v, e); } });
    return e;
  };
  const index = (e) => { if (e.id) byId.set(e.id, e); e.children.forEach(index); };
  const unindex = (e) => { if (e.id) byId.delete(e.id); e.children.forEach(unindex); };
  const body = mk('body');
  const listeners = {};
  return { body, createElement: mk, getElementById: (id) => { const e = byId.get(id); return e && attached(e, body) ? e : null; },
    listeners, addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
    fire(t) { (listeners[t] || []).slice().forEach((f) => f({ type: t })); } };
}
const attached = (e, body) => { for (let n = e; n; n = n.parentNode) if (n === body) return true; return false; };
// state: how the browser creates the AudioContext ('running', or 'suspended' before the page was clicked or typed in).
// A suspended context's resume() only lands once the page has had a click or key press (the browser's rule).
function load(state = 'running') {
  const timers = [];
  let chimes = 0, resumes = 0, activated = false;
  class Osc { constructor() { this.frequency = {}; } connect() {} start() { chimes++; } stop() {} }
  const ctx = { document: fakeDom(), timers, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
    AudioContext: class { constructor() { this.state = state; this.currentTime = 0; this.destination = {}; } createOscillator() { return new Osc(); }
      resume() { resumes++; if (activated) this.state = 'running'; const self = this; return { then(ok) { if (self.state === 'running') ok(); return this; }, catch() { return this; } }; }
      createGain() { return { connect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }; } } };
  ctx.activate = () => { activated = true; }; ctx.resumes = () => resumes;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(KIT, 'harness-notice-ui.js'), 'utf8'), ctx);
  ctx.chimes = () => chimes;
  return ctx;
}

test('the banner: the harness words at the top with a chime, once per line; it stays until the trader closes it', () => {
  const w = load();
  const card = H.cardFor(line(), 'Sim101');
  assert.equal(w.PPHarnessNotice.show(card), true);
  const box = w.document.getElementById('pp-harness-notice-' + card.id);
  assert.ok(box, 'on the page');
  assert.equal(box.attrs.role, 'alert');
  assert.equal(w.document.getElementById(box.id + '-text').textContent, 'Added to a position while open trades were down $140.', 'the harness\'s own words');
  assert.equal(w.chimes(), 2, 'one short two-note chime');
  assert.equal(w.PPHarnessNotice.show(card), false, 'the same line again in this page: nothing');
  assert.equal(w.chimes(), 2);
  // R8 (24 Nov): the added_to_loser banner rose at 17:46:11 and left itself at 17:47:11; Anoop looked at 17:48.
  assert.equal(w.timers.length, 0, 'no timer takes it away');
  assert.ok(w.document.getElementById(box.id), 'still there two minutes later');
  w.document.getElementById(box.id + '-x').onclick();
  assert.equal(w.document.getElementById(box.id), null, 'closed with the cross');
  assert.equal(w.document.getElementById('pp-harness-notice'), null, 'and the empty stack with it');
});

test('sound: a context the browser started suspended is resumed; after the first click on the page the next chime plays', () => {
  const w = load('suspended');
  w.PPHarnessNotice.show(H.cardFor(line(), 'Sim101'));
  assert.equal(w.chimes(), 0, 'locked: no sound yet, and no error');
  assert.ok(w.resumes() >= 1, 'it tried to resume');
  assert.ok(w.document.getElementById('pp-harness-notice'), 'the banner shows either way');
  w.activate(); w.document.fire('pointerdown'); // the trader clicks anywhere on the desk
  assert.equal((w.document.listeners.pointerdown || []).length, 0, 'the unlock runs once');
  w.PPHarnessNotice.show(H.cardFor(line({ trade_id: 't7' }), 'Sim101'));
  assert.equal(w.chimes(), 2, 'the next line chimes');
});

test('the banner keeps at most three, the oldest leaving first', () => {
  const w = load();
  const cards = [1, 2, 3, 4].map((i) => H.cardFor(line({ trade_id: 't' + i }), 'Sim101'));
  cards.forEach((c) => w.PPHarnessNotice.show(c));
  const s = w.document.getElementById('pp-harness-notice');
  assert.deepStrictEqual(s.children.map((c) => c.id), cards.slice(1).map((c) => 'pp-harness-notice-' + c.id));
});

test('wiring: the server flags only the live broadcast; the page raises it from that flag, never from a replay; warn only', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  // One brain, Phase H (2026-11-26): a stage line is Maru's bubble, not a harness card (maru.test.js); the rest as before.
  assert.match(server, /for \(const card of r\.show\) if \(!maru\.isStage\(card\)\) broadcast\(\{ type: 'harness-line', card, notice: harnessLines\.noticeFor\(card\) \}\);/);
  assert.match(server, /for \(const card of today\) if \(!maru\.isStage\(card\)\) send\(ws, \{ type: 'harness-line', card, replay: true \}\);/, 'the replay carries no notice');
  const ws = fs.readFileSync(path.join(KIT, 'live-ws.js'), 'utf8');
  // 2026-11-25 (Anoop): the page no longer raises the banner; the chat line is the one place the desk says it.
  assert.ok(!/PPHarnessNotice\.show\(/.test(ws), 'no pop-up banner for harness lines');
  assert.match(ws, /case 'harness-line':\s*if \(m\.card && m\.card\.id && m\.card\.title\) thread\(/, 'the line still lands in the chat');
  const html = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
  assert.ok(html.indexOf('harness-notice-ui.js') > html.indexOf('day-stop-overlay-ui.js') && html.indexOf('harness-notice-ui.js') < html.indexOf('live-ws.js'));
  const ui = fs.readFileSync(path.join(KIT, 'harness-notice-ui.js'), 'utf8');
  assert.doesNotMatch(ui, /placeMarketOrder|trading_place|flatten|ws\.send|fetch\(/, 'display only');
  assert.ok(Number(/z-index:(\d+)/.exec(ui)[1]) < 10000, 'below the full-screen day-stop screen');
});
