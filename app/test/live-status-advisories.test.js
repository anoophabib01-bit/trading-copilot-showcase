'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../live-status');

const BASE = {
  mode: 'eval',
  rules: { sizeCap: 4, tradesPerDay: 10, dailyLossTiers: { yellow: 150, red: 300, stop: 400 } },
  pnl: { value: -180, source: 'broker' },
  tradeCount: { value: 3 },
  position: '2 MNQ BUY',
  watchers: { tvConnected: true, rows: [] },
  recent: [],
};

const withAdv = (a) => L.renderNowMarkdown(Object.assign({}, BASE, { advisories: a }), 1758500000000);

test('NO advisories renders NO section — a page of blank headings stops being read', () => {
  assert.ok(!/Advisories/.test(L.renderNowMarkdown(BASE, Date.now())));
  assert.ok(!/Advisories/.test(withAdv({})));
  assert.ok(!/Advisories/.test(withAdv({ ladder: null, inTrade: null, battery: null })));
  assert.ok(!/Advisories/.test(withAdv({ ladder: { rung: null } })));
  assert.ok(!/Advisories/.test(withAdv({ battery: {} })));
});

test('the ladder rung renders when it is known', () => {
  const md = withAdv({ ladder: { rung: 'REDUCE', label: 'REDUCE', reason: 'the day is 80 percent into its stop' } });
  assert.match(md, /## Advisories/);
  assert.match(md, /REDUCE/);
  assert.match(md, /into its stop/);
});

test('a rung with no reason still renders', () => {
  assert.match(withAdv({ ladder: { rung: 'KILL' } }), /KILL/);
});

test('IN TRADE renders its state, R, open P&L and hold time', () => {
  const md = withAdv({ inTrade: { state: 'WEAKENING', symbol: 'MNQ', r: 0.4, openPnl: -20, heldMin: 6, hasLevels: true, reason: 'the trade is -0.3R' } });
  assert.match(md, /IN TRADE/);
  assert.match(md, /weakening/);
  assert.match(md, /peak 0\.4R/);
  assert.match(md, /-\$20\.00 open/);
  assert.match(md, /6 min/);
  assert.match(md, /-0\.3R/);
});

test('a position with no recorded stop says so on the phone too', () => {
  const md = withAdv({ inTrade: { state: 'WATCHING', symbol: 'MNQ', hasLevels: false } });
  assert.match(md, /no stop recorded/);
  assert.ok(!/peak/.test(md), 'no R may be shown for a trade with no risk');
});

test('the Jev battery line renders with its model and time', () => {
  const md = withAdv({ battery: { line: 'Jev read - regime: trend_up (firm)', model: 'jev-1.13.0', at: '20:04' } });
  assert.match(md, /JEV/);
  assert.match(md, /trend_up/);
  assert.match(md, /jev-1\.13\.0/);
  assert.match(md, /20:04/);
});

test('all three render together, in a stable order', () => {
  const md = withAdv({
    ladder: { rung: 'RUN', label: 'RUN', reason: 'every input nominal' },
    inTrade: { state: 'INTACT', symbol: 'MNQ', r: 1, hasLevels: true },
    battery: { line: 'Jev read - regime: range (split)' },
  });
  const sec = md.split('## Advisories')[1].split('## Watchers')[0];
  assert.ok(sec.indexOf('RUN') < sec.indexOf('IN TRADE'));
  assert.ok(sec.indexOf('IN TRADE') < sec.indexOf('JEV'));
});

test('the section sits before Watchers and after Position', () => {
  const md = withAdv({ ladder: { rung: 'RUN' } });
  assert.ok(md.indexOf('## Position') < md.indexOf('## Advisories'));
  assert.ok(md.indexOf('## Advisories') < md.indexOf('## Watchers'));
});

test('the renderer adds no percentage of its own — it prints the words it is handed', () => {
  // Deliberately NOT 'no percent can ever appear'. A percent CAN and SHOULD
  // appear from the ladder's own dollar-based reason ('the day is 80% into its
  // stop') — that is a fact about money, not a probability, and suppressing it
  // would remove useful information. The invariant is narrower and is the one
  // TYPESAFE_SPEC.md actually states: a Jev CONFIDENCE must never be rendered
  // as a chance of anything. This renderer takes a line that already collapsed
  // confidence to words and must pass it through untouched.
  const line = 'Jev read - thesis status: intact (firm); room left: Extended (split)';
  const md = withAdv({ inTrade: { state: 'INTACT', r: 1.5, hasLevels: true }, battery: { line } });
  assert.ok(md.indexOf(line) >= 0, 'the battery line must survive verbatim');
  assert.ok(!/%/.test(md), 'nothing in this render may invent a percentage: ' + md);
});

test('junk in the advisory object cannot throw or print undefined', () => {
  for (const a of [{ ladder: 'yes' }, { inTrade: 7 }, { battery: 'x' }, { ladder: {} }, { inTrade: {} }, { inTrade: { state: 0 } }]) {
    const md = withAdv(a);
    assert.equal(typeof md, 'string');
    assert.ok(!/undefined/.test(md), JSON.stringify(a));
    assert.ok(!/NaN/.test(md), JSON.stringify(a));
  }
});