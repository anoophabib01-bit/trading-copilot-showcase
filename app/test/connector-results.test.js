'use strict';
// Connector 1.0 Phase 1: Connector results feed Level Watch, the forensics line and the day stop on the cloud desk.
const test = require('node:test');
const assert = require('node:assert/strict');
const { levelsFromResult, excursionFor, dayTiersFromWeb } = require('../connector-results');
const { rootSymbol } = require('../nt8-parity');
const levelWatch = require('../level-watch');

const result = {
  last: 28010, band: 5,
  levels: [
    { key: 'pdh', label: 'PDH', price: 28022, status: 'untouched' },
    { key: 'pdl', label: 'PDL', price: 27950, status: 'tested' },
    { key: 'asia_h', label: 'Asia high', price: 28012, status: 'broken' },
  ],
};

test('levels: nearest live level above and below, distance in points and dollars, broken skipped', () => {
  const w = levelsFromResult(result, [], { band: 5, pointValue: 2 });
  assert.equal(w.last, 28010);
  assert.equal(w.above.key, 'pdh');
  assert.equal(w.above.dist, 12);
  assert.equal(w.above.usd, 24);
  assert.equal(w.below.key, 'pdl');
  assert.equal(w.at, null, 'Asia high is within the band but broken');
  // The desk's copy line reads it unchanged.
  assert.equal(levelWatch.copyLine(w, 'MNQ'), 'MNQ levels: PDH 28022, PDL 27950');
});

test("levels: the trader's own levels join, measured from the result's last price", () => {
  const w = levelsFromResult(result, [{ key: 'u:1', label: '1H OB', price: 28013, mine: true }, { key: 'u:2', label: 'dup', price: 28022 }], { band: 5, pointValue: 2 });
  const mine = w.levels.find((l) => l.key === 'u:1');
  assert.deepEqual([mine.status, mine.dist, mine.side], ['untouched', 3, 'above']);
  assert.equal(w.at.key, 'u:1', 'within the band, so price is at it');
  assert.equal(w.levels.filter((l) => l.price === 28022).length, 1, 'a level at the same price is not doubled');
});

test('levels: no last price, no view', () => {
  assert.equal(levelsFromResult({ levels: [] }, []), null);
  assert.equal(levelsFromResult(null, []), null);
});

test('excursion: matched by instrument and exit time within 2 minutes', () => {
  const x = Date.parse('2026-11-12T10:15:00Z');
  const ex = [
    { template: 'excursion', instrument: 'MNQ 12-26', data: { instrument: 'MNQ 12-26', exit_at: '2026-11-12T10:15:20Z', mfe_pts: 8.5, mae_pts: 22, mfe_usd: 51, mae_usd: 132 } },
    { template: 'excursion', instrument: 'MGC 02-27', data: { instrument: 'MGC 02-27', exit_at: '2026-11-12T10:15:00Z', mfe_pts: 1, mae_pts: 1 } },
  ];
  assert.deepEqual(excursionFor({ x }, 'MNQ', ex, rootSymbol), { mfe: 8.5, mae: 22, mfeUsd: 51, maeUsd: 132 });
  assert.equal(excursionFor({ x: x + 10 * 60000 }, 'MNQ', ex, rootSymbol), null, 'a different trade');
  assert.equal(excursionFor({ x }, 'ES', ex, rootSymbol), null);
  const partial = [{ template: 'excursion', instrument: 'MNQ 12-26', data: Object.assign({}, ex[0].data, { partial: true }) }];
  assert.equal(excursionFor({ x }, 'MNQ', partial, rootSymbol), null, 'the Connector started mid-trade: no number rather than a short one');
});

test('day stop from My rules: only when the desk has no tiers of its own', () => {
  const web = [{ account: 'Sim101', daily_stop: 400 }];
  assert.deepEqual(dayTiersFromWeb(web, 'Sim101', {}), { yellow: -200, red: -300, hard: -400 });
  assert.equal(dayTiersFromWeb(web, 'Sim101', { dailyLossTiers: { hard: -500 } }), null, 'the desk value stays');
  assert.equal(dayTiersFromWeb(web, 'Other', {}), null);
  assert.equal(dayTiersFromWeb([{ account: 'Sim101', daily_stop: null }], 'Sim101', {}), null);
});
