'use strict';
// 2026-11-26 (Anoop): "Payout parther reads one chart which is screenshort. however user does not know. add a some
// kind of indication that lets the user know about it." The chip existed — a 7px dot, the symbol and the price —
// but the words "Reading now" only appeared after the menu was opened, and nothing ever said that the desk reads
// ONE chart, by taking a picture of it. The chip now says "Chart", and the menu opens with that in plain words plus
// how fresh the read is. No new plumbing: PP_QUOTE_WHY and PP_QUOTE_STALE were already kept by live-ws.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('../renderer/design/vendor/babel.min.js');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const SRC = fs.readFileSync(path.join(KIT, 'v2-shell.jsx'), 'utf8');

test('the chip says Chart beside the symbol and the price', () => {
  assert.match(SRC, />Chart<\/span><b style=\{\{fontFamily:'var\(--font-mono\)'\}\}>\{inst\}<\/b>/,
    'the word sits immediately before the symbol');
});

test('the menu says, in plain words, that one chart is read and that it is a picture', () => {
  assert.ok(SRC.includes('reads <b>one chart at a time</b>'), 'one chart at a time');
  assert.ok(SRC.includes('it takes a picture of this chart and reads it'), 'how it reads it');
  assert.ok(SRC.includes('Everything the desk says about price comes from this one.'), 'why it matters');
});

test('the menu says how fresh the read is, and never claims a live read when the price is stale', () => {
  assert.ok(SRC.includes("window.PP_QUOTE_WHY||(window.PP_QUOTE_STALE?'Market closed: this is the last traded price':'Reading this chart now')"),
    'the age line falls back the same way the dot does');
  assert.ok(SRC.includes("color:window.PP_QUOTE_STALE?'var(--amber)':'var(--text-dim)'"),
    'a stale read is amber, not quiet grey');
});

test('the explainer sits above the instrument list, and the list still works', () => {
  const head = SRC.indexOf("{head:'Reading now");
  const note = SRC.indexOf('reads <b>one chart at a time</b>');
  const list = SRC.indexOf('PP.instruments.filter(x=>x.watch)');
  assert.ok(head > 0 && note > head && list > note, 'head, then the explanation, then the choices');
  assert.ok(SRC.includes('{head:\'Add from your watchlist\'}'), 'the watchlist section survives');
});

test('v2-shell still compiles as JSX', () => {
  assert.doesNotThrow(() => babel.transform(SRC, { presets: ['react'] }));
});
