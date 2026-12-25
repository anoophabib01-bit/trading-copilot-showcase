'use strict';
// V3 toasts: a repeated alarm must read as ONE alarm.
//
// live-ws.js suppresses a repeat for 60s, but a warn toast stays up for 90s. So
// from second 60 to second 90 an alarm that was still firing stacked a second,
// identical card on top of the first — two copies of "A guard is not protecting".
// notify() is run for real here, lifted out of the page with fake timers.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const HTML = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
const WS = fs.readFileSync(path.join(KIT, 'live-ws.js'), 'utf8');

function harness() {
  let toasts = [], clock = 0, seq = 0;
  const timers = new Map();
  const React = {
    useState: () => [toasts, (f) => { toasts = f(toasts); }],
    useRef: (v) => ({ current: v }),
  };
  const fakeSet = (fn, ms) => { timers.set(++seq, { fn, at: clock + ms }); return seq; };
  const fakeClear = (id) => { timers.delete(id); };
  const line = HTML.split('\n').find((l) => l.includes('const [toasts,setToasts]'));
  const notify = new Function('React', 'setTimeout', 'clearTimeout', line + '\nreturn notify;')(React, fakeSet, fakeClear);
  return {
    notify,
    toasts: () => toasts,
    advance(ms) {
      clock += ms;
      for (const [id, t] of [...timers]) if (t.at <= clock) { timers.delete(id); t.fn(); }
    },
  };
}

test('the same alarm repeating while its toast is up stays one card', () => {
  const h = harness();
  h.notify('⚠ A guard is not protecting', 'warn');
  h.advance(61000);
  h.notify('⚠ A guard is not protecting', 'warn');
  assert.strictEqual(h.toasts().length, 1);
});

test('a repeat restarts the clock, so a live alarm does not vanish early', () => {
  const h = harness();
  h.notify('stale', 'warn');
  h.advance(61000);
  h.notify('stale', 'warn');
  h.advance(60000);                       // 121s in: past the first toast's 90s
  assert.strictEqual(h.toasts().length, 1, 'still up, 60s after the repeat');
  h.advance(30000);
  assert.strictEqual(h.toasts().length, 0, 'gone 90s after the last repeat');
});

test('different alarms still get their own cards', () => {
  const h = harness();
  h.notify('size guard stale', 'warn');
  h.notify('stop guard blind', 'warn');
  assert.strictEqual(h.toasts().length, 2);
});

test('an alarm that returns after clearing shows again', () => {
  const h = harness();
  h.notify('stale', 'warn');
  h.advance(90000);
  assert.strictEqual(h.toasts().length, 0);
  h.notify('stale', 'warn');
  assert.strictEqual(h.toasts().length, 1);
});

test('unknown server events cannot fall through into the guard alarm', () => {
  const start = WS.indexOf('must not vanish');
  const end = WS.indexOf("case 'guard-unprotected':", start);
  assert.ok(start > 0 && end > start, 'default: sits directly above guard-unprotected');
  assert.match(WS.slice(start, end), /\bbreak;/, 'default: must break before guard-unprotected');
});
