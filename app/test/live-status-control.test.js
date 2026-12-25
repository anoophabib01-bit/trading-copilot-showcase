'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../live-status');

const BASE = {
  mode: 'eval',
  rules: { sizeCap: 4, tradesPerDay: 10, dailyLossTiers: { yellow: 150, red: 300, stop: 400 } },
  pnl: { value: -180, source: 'broker' },
  tradeCount: { value: 3 },
  position: 'FLAT',
  watchers: { tvConnected: true, rows: [] },
  recent: [],
};
const withAu = (a) => L.renderNowMarkdown(Object.assign({}, BASE, { autonomy: a }), 1758500000000);
const section = (md) => (md.split('## Control')[1] || '').split('## Watchers')[0];

test('NO autonomy verdict renders NO section', () => {
  assert.ok(!/## Control/.test(L.renderNowMarkdown(BASE, Date.now())));
  assert.ok(!/## Control/.test(withAu(null)));
  assert.ok(!/## Control/.test(withAu(undefined)));
});

test('the mode in charge and the armer render; the shadow-day count does NOT', () => {
  // 2026-10-01: this asserted "6 shadow days" rendered. SHADOW is gone as a
  // mode, so nothing increments that counter and it can only ever read 6. A
  // number that cannot move, printed on a line describing LIVE state, is the
  // same defect as a status badge derived from a config flag — it looks like
  // current information. The value stays on disk and in
  // scripts/autonomy-report.js, where it plainly reads as history.
  const md = withAu({ mode: 'assist', effectiveMode: 'assist', allowed: true, armedBy: 'anoop', shadowDays: 6, blockers: [], perPlaybook: [] });
  const s = section(md);
  assert.match(s, /ASSIST/);
  assert.match(s, /armed by anoop/);
  assert.ok(!/shadow days/.test(s), 'a frozen historical count must not sit on a live-state line');
});

test('when the gate holds a request back, the page says so plainly', () => {
  const held = section(withAu({ mode: 'live', effectiveMode: 'shadow', allowed: false, blockers: [] }));
  assert.match(held, /gate is holding it at SHADOW/);
  const notHeld = section(withAu({ mode: 'shadow', effectiveMode: 'shadow', allowed: false, blockers: [] }));
  assert.ok(!/holding it/.test(notHeld));
});

test('the blockers render as a to-do list, not a wall', () => {
  const md = withAu({ mode: 'shadow', effectiveMode: 'shadow', allowed: false, shadowDays: 6,
    blockers: ['needs 40 resolved trades for B, has 1', 'needs profit factor >= 1.3 after costs, has 0.00', 'needs 20 days in SHADOW first, has 6'],
    perPlaybook: [{ playbook: 'A', effectiveMode: 'shadow' }, { playbook: 'B', effectiveMode: 'shadow' }] });
  const s = section(md);
  assert.match(s, /Still needed:/);
  assert.match(s, /needs 40 resolved trades for B, has 1/);
  assert.match(s, /has 0\.00/);
  assert.match(s, /A SHADOW/);
  assert.match(s, /B SHADOW/);
});

test('an ALLOWED verdict does not print a still-needed list', () => {
  const s = section(withAu({ mode: 'live', effectiveMode: 'live', allowed: true, blockers: [], perPlaybook: [] }));
  assert.ok(!/Still needed/.test(s));
  assert.match(s, /LIVE/);
});

test('the blocker list is capped so one bad read cannot fill the page', () => {
  const many = []; for (let i = 0; i < 20; i++) many.push('requirement number ' + i);
  const s = section(withAu({ mode: 'shadow', effectiveMode: 'shadow', allowed: false, blockers: many }));
  assert.equal((s.match(/- requirement number/g) || []).length, 6);
});

test('junk cannot throw or print undefined', () => {
  for (const a of [{}, { mode: 1 }, { blockers: 'yes' }, { perPlaybook: 'x' }, { perPlaybook: [{}] }]) {
    const md = withAu(a);
    assert.equal(typeof md, 'string');
    assert.ok(!/undefined/.test(md), JSON.stringify(a));
    assert.ok(!/NaN/.test(md), JSON.stringify(a));
  }
});

test('Control sits after Advisories and before Watchers', () => {
  const md = withAu({ mode: 'shadow', effectiveMode: 'shadow', allowed: false, blockers: [] });
  assert.ok(md.indexOf('## Advisories') < md.indexOf('## Control') || md.indexOf('## Advisories') < 0);
  assert.ok(md.indexOf('## Control') < md.indexOf('## Watchers'));
});