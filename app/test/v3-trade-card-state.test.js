'use strict';
// V3 Trade Card: the card must follow the POSITION, not the one-off "opened" event.
//
// The card in the chat was only ever created by a `position-event` of kind
// `opened`, which the server sends once, to whichever page is connected at that
// second. A desk opened or reloaded mid-trade (or one that missed that message)
// had no card at all until a guard happened to fire, and its 5 s tick did
// nothing because it returns early when no card exists. live-ws.js is run for
// real here with a fake socket and a fake clock.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const WS = fs.readFileSync(path.join(KIT, 'live-ws.js'), 'utf8');
const RULES = fs.readFileSync(path.join(KIT, 'trade-rules.js'), 'utf8');

function harness() {
  let clock = 1794480000000;
  const threads = [], ticks = [];
  let sock = null;
  class FakeDate extends Date { static now() { return clock; } }
  function FakeSocket() { sock = this; this.readyState = 0; this.send = () => {}; }
  const noop = () => {};
  const window = { PP_RULES: {}, addEventListener: noop, dispatchEvent: noop };
  new Function('window', 'module', fs.readFileSync(path.join(__dirname, '..', 'size-words.js'), 'utf8'))(window, undefined); // the page loads it before live-ws.js
  new Function('window', RULES.replace("typeof module !== 'undefined' && module.exports", 'false'))(window);
  const ui = new Proxy({ thread: (m) => threads.push(JSON.parse(JSON.stringify(m))) }, { get: (t, k) => t[k] || noop });
  new Function('window', 'location', 'WebSocket', 'setInterval', 'clearInterval', 'setTimeout', 'Date', 'CustomEvent', 'Event', 'document', 'console', WS)(
    window, { protocol: 'http:', host: 'x' }, FakeSocket,
    (fn, ms) => { ticks.push({ fn, ms }); return ticks.length; }, noop, noop, FakeDate,
    function () {}, function () {}, { addEventListener: noop, visibilityState: 'visible' }, { error: noop, warn: noop, log: noop });
  window.PPLiveBind(ui);
  return {
    say: (m) => sock.onmessage({ data: JSON.stringify(m) }),
    tick(ms) { clock += ms || 5000; ticks.filter((t) => t.ms === 5000).forEach((t) => t.fn()); },
    cards: () => { const by = {}; threads.filter((m) => /^trade-/.test(m.id || '')).forEach((m) => { by[m.id] = m; }); return Object.values(by); },
    open: function () { return this.cards().filter((m) => m.status === 'open'); },
  };
}
const pos = (o) => ({ type: 'protection-state', data: { positions: [Object.assign({ symbol: 'MNQZ6', side: 'long', size: 2, hasStop: true, holdSec: 300 }, o)] } });
const flat = { type: 'protection-state', data: { positions: [] } };

test('the opened event still starts the card (unchanged behaviour)', () => {
  const h = harness();
  h.say({ type: 'position-event', at: 1, events: [{ kind: 'opened', side: 'Buy', qty: 2, symbol: 'MNQZ6', text: 'Opened long 2 MNQ' }] });
  assert.strictEqual(h.open().length, 1);
});

test('a desk opened mid-trade shows the Trade Card from the position', () => {
  const h = harness();
  h.say(pos());
  h.tick();
  assert.strictEqual(h.open().length, 1, 'one open card');
  assert.match(h.open()[0].title, /LONG 2 MNQ/);
});

test('mid-trade, a size over the cap shows the size row without waiting for the guard to fire again', () => {
  const h = harness();
  h.say({ type: 'rules', data: { sizeCap: 4 } });
  h.say(pos({ size: 6 }));
  h.tick();
  assert.ok(h.open()[0] && h.open()[0].rules && h.open()[0].rules.size, 'size row present');
  assert.strictEqual(h.open()[0].rules.size.data.cap, 4);
});

test('mid-trade, a position with no stop shows the stop row', () => {
  const h = harness();
  h.say(pos({ hasStop: false, holdSec: 30 }));
  h.tick();
  assert.ok(h.open()[0] && h.open()[0].rules && h.open()[0].rules.stop, 'stop row present');
});

test('the position read landing just before the opened event still makes ONE card', () => {
  // The server broadcasts protection-state before position-event inside the same poll.
  const h = harness();
  h.say(pos({ holdSec: 2 }));
  h.tick();
  h.say({ type: 'position-event', at: 1794480000000 + 5000, events: [{ kind: 'opened', side: 'Buy', qty: 2, symbol: 'MNQZ6', text: 'Opened long 2 MNQ' }] });
  assert.strictEqual(h.open().length, 1);
  assert.strictEqual(h.open()[0].lines.length, 1, 'the opened line is on that card');
});

test('a stale position read after the close does not reopen a card', () => {
  const h = harness();
  h.say({ type: 'position-event', at: 1, events: [{ kind: 'opened', side: 'Buy', qty: 2, symbol: 'MNQZ6', text: 'Opened long 2 MNQ' }] });
  h.say(pos());
  h.tick();
  h.say({ type: 'trade-receipt', data: { id: 'r1', headline: 'Long 2 MNQ −$95', checks: [], closedAt: 5 } });
  h.tick(); // the position read has not caught up yet: it still lists the closed trade
  assert.strictEqual(h.open().length, 0);
  h.say(flat);
  h.tick();
  assert.strictEqual(h.open().length, 0);
});

test('a new trade after a close gets its own card', () => {
  const h = harness();
  h.say(pos());
  h.tick();
  h.say({ type: 'trade-receipt', data: { id: 'r1', headline: 'Long 2 MNQ −$95', checks: [], closedAt: 5 } });
  h.say(flat);
  h.tick(60000);
  h.say(pos({ side: 'short', size: 1, holdSec: 10 }));
  h.tick();
  assert.strictEqual(h.open().length, 1);
  assert.match(h.open()[0].title, /SHORT 1 MNQ/);
});
