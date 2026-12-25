'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const q = require('../quotes');

test('every quote names the person who said it and says how to follow it today', () => {
  assert.ok(q.QUOTES.length >= 25, 'a bigger library: ' + q.QUOTES.length);
  for (const x of q.QUOTES) {
    assert.ok(x.text && x.who && x.follow, JSON.stringify(x));
    assert.ok(x.text.split(/\s+/).length <= 30, 'kept short: ' + x.text);
  }
});

test('the quote of the day stays the same all day and changes with the date', () => {
  assert.deepEqual(q.quoteFor('2026-11-03'), q.quoteFor('2026-11-03'));
  const days = new Set(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'].map((d) => q.quoteFor(d).text));
  assert.ok(days.size >= 3);
});

test('chat asks for motivation or a quote get one, with the name and how to follow it', () => {
  const a = q.answerFor('motivate me', { today: '2026-11-03' });
  const day = q.quoteFor('2026-11-03');
  assert.match(a, new RegExp(day.who));
  assert.match(a, /How to follow it today/);
  assert.ok(q.answerFor('give me a trading quote', { today: '2026-11-03' }));
});

test('another quote gives a different one, and all quotes lists every name', () => {
  const day = q.quoteFor('2026-11-03');
  const b = q.answerFor('another quote', { today: '2026-11-03', rand: () => 0 });
  assert.doesNotMatch(b, new RegExp(day.text.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const all = q.answerFor('show all quotes', { today: '2026-11-03' });
  for (const x of q.QUOTES) assert.ok(all.includes(x.who), x.who);
});

test('price and trade questions are left to the coach', () => {
  assert.equal(q.answerFor("what's the quote on MNQ right now", {}), null);
  assert.equal(q.answerFor('should I go long here', {}), null);
});

test('the chat checks the quote library first, in every mode, and the recap shows how to follow it', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('function replySupportIfAsked');
  const fn = src.slice(at, src.indexOf('\n}', at));
  assert.match(fn, /require\('\.\/quotes'\)\.answerFor/);
  assert.doesNotMatch(fn, /if \(!NT8_MODE\) return false;/);
  const r = require('../morning-recap').buildMorningRecap({ hist: [], today: '2026-11-03' });
  assert.ok(r.quote.follow && r.quote.src);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-morning.jsx'), 'utf8'), /How to follow it today/);
});
