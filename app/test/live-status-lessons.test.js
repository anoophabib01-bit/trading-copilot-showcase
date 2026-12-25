'use strict';
// ── live-status-lessons.test.js (2026-09-22) ──────────────────────────────
// The Playbook lessons section is the only place the app's own learning about
// the PLAYBOOKS becomes visible to a human. These pin that it never invents a
// lesson, never hides a shortfall, and never prints an empty heading.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../live-status');

const BASE = {
  mode: 'eval',
  rules: { sizeCap: 4, tradesPerDay: 10, dailyLossTiers: { yellow: 150, red: 300, stop: 400 } },
  pnl: { value: 0, source: 'broker' },
  tradeCount: { value: 0 },
  position: null,
  watchers: { tvConnected: true, rows: [] },
  recent: [],
};

const withLessons = (l) => L.renderNowMarkdown(Object.assign({}, BASE, { playbookLessons: l }), 1758500000000);

test('no lessons object renders NO section — an empty heading stops being read', () => {
  assert.ok(!/Playbook lessons/.test(L.renderNowMarkdown(BASE, Date.now())));
  assert.ok(!/Playbook lessons/.test(withLessons(null)));
  assert.ok(!/Playbook lessons/.test(withLessons(undefined)));
});

test('a formed lesson renders its playbook, cause, reason and what to look at', () => {
  const md = withLessons({
    formed: [{
      playbook: 'C-ADX',
      label: 'stopped out within a couple of bars',
      reason: 'C-ADX keeps failing the same way: stopped out within a couple of bars — on 15 separate days, owning 66% of its loss.',
      fix: 'This is the signature of entering late. A stop buffer and an entry trigger are the two things worth looking at.',
    }],
    shortOfEvidence: 0,
    records: 89,
  });
  assert.match(md, /## Playbook lessons/);
  assert.match(md, /C-ADX/);
  assert.match(md, /stopped out within a couple of bars/);
  assert.match(md, /15 separate days/);
  assert.match(md, /look at:/);
  assert.match(md, /entering late/);
});

test('with no lesson formed the section states the SHORTFALL, not silence', () => {
  // 'Nothing yet' and 'two playbooks are one day short' are different facts,
  // and only the second says the bar is working rather than the data empty.
  const md = withLessons({ formed: [], shortOfEvidence: 2, records: 6 });
  assert.match(md, /## Playbook lessons/);
  assert.match(md, /none yet/);
  assert.match(md, /short of the evidence bar/);
  assert.match(md, /6 resolved orders/);
});

test('formed lessons AND a shortfall are both reported', () => {
  const md = withLessons({
    formed: [{ playbook: 'A', label: 'x', reason: 'y', fix: 'z' }],
    shortOfEvidence: 3,
    records: 40,
  });
  assert.match(md, /## Playbook lessons/);
  assert.match(md, /still short of the bar/);
});

test('a lesson with no fix still renders rather than printing undefined', () => {
  const md = withLessons({ formed: [{ playbook: 'B', label: 'stopped out', reason: 'because' }], shortOfEvidence: 0 });
  assert.match(md, /stopped out/);
  assert.ok(!/undefined/.test(md), 'a missing fix must not leak the word undefined');
});

test('a malformed lessons object cannot throw the renderer', () => {
  for (const bad of [{}, { formed: 'nope' }, { formed: [], shortOfEvidence: null }]) {
    assert.doesNotThrow(() => withLessons(bad));
  }
});
