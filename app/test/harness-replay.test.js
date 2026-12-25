'use strict';
// Phase F (2026-11-26): the replay that proves the desk can show only the harness.
// habib22's recorded harness lines (test/fixtures/harness-lines-habib22-2026-11-23-to-25.json: 95 lines, 23 to 25 Nov,
// Sim101 on the futures desk, the MetaTrader 5 demo on the forex desk) are played through the real bridge store
// (cloud/bridge/server.js keepLines + linesAfter, polled every 5 s) and the real desk fold (harness-lines.js), with
// EVERY group owned. Two promises:
//   1. Drops nothing: every line the harness showed the trader reaches the desk chat, in its own words.
//   2. Says nothing twice: no card is said twice (a day row only again when its words changed, and then under the same
//      card, which the chat replaces), and every desk twin of every group goes silent through a call site that really
//      exists on the v3 desk, or names no alarm there at all.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../harness-lines');
const bridge = require('../../cloud/bridge/server.js');

const APP = path.join(__dirname, '..');
const KIT = path.join(APP, 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n');
const FX = JSON.parse(read(__dirname, 'fixtures', 'harness-lines-habib22-2026-11-23-to-25.json'));
const ROWS = FX.rows.map((r) => Object.fromEntries(FX.fields.map((f, i) => [f, r[i]])));
const FULL = Object.keys(H.GROUPS);
const DESKS = { futures: 'Sim101', forex: '53089657@ICMarketsSC-Demo' };
const isForex = (a) => /^[0-9]+@[^\s]/.test(String(a || ''));

// The harness writes a day row early and replaces it as the day goes on; the fixture holds its last version. An earlier
// version is put back at the first line of that account's day, so the replay also covers the replacement.
const EARLIER = 'Today: (an earlier sum of the same day)';
function withEarlierDayRows(rows) {
  const out = rows.slice();
  for (const d of rows.filter((r) => r.code === 'day')) {
    const first = rows.find((r) => r.account === d.account && r.day === d.day && r.code !== 'day');
    if (first && first.at < d.at) out.push({ ...d, text: EARLIER, at: first.at });
  }
  return out;
}

// One desk: the rows reach the bridge in 5-second polls, the desk asks the bridge for the lines after its cursor every
// 5 s and folds them, and its seen state is saved and read back as JSON between polls (a restart at any poll).
function replay(market, owns) {
  const mine = withEarlierDayRows(ROWS).filter((r) => isForex(r.account) === (market === 'forex'));
  const buckets = new Map();
  for (const r of mine) { const b = Math.floor(Date.parse(r.at) / 5000); if (!buckets.has(b)) buckets.set(b, []); buckets.get(b).push(r); }
  let store = [], seen = { cursor: null, keys: [], recent: [] };
  const said = [];
  for (const b of [...buckets.keys()].sort((x, y) => x - y)) {
    store = bridge.keepLines(store, buckets.get(b), market);
    const r = H.fold(seen, bridge.linesAfter(store, seen.cursor), owns, (b + 1) * 5000, DESKS[market]);
    seen = JSON.parse(JSON.stringify(r.seen));
    said.push(...r.show);
  }
  return { mine, store, seen, said };
}

test('the recording: 95 shown lines over three days and both markets, with the groups a real day hits', () => {
  assert.equal(ROWS.length, 95);
  const codes = new Set(ROWS.map((r) => r.code));
  for (const c of ['break', 'held_break', 'held_stop', 'revenge', 'size_up', 'size_cap', 'trade_stop', 'no_stop', 'day_stop', 'trade_count', 'day'])
    assert.ok(codes.has(c), c + ' is in the recording');
  assert.equal(ROWS.filter((r) => isForex(r.account)).length, 21, 'forex lines');
  assert.ok(ROWS.filter((r) => r.at === '2026-11-23T11:29:01.270362+00:00').length >= 10, 'a burst of lines written in the same instant');
});

for (const market of Object.keys(DESKS)) {
  test(market + ' desk, every group owned: every harness line reaches the chat once, in its own words (drops nothing)', () => {
    const { mine, said } = replay(market, FULL);
    const finalText = new Map();
    for (const r of mine) if (r.text !== EARLIER) finalText.set('hl-' + H.lineKey(r), r.text);
    assert.ok(finalText.size > 0);
    const last = new Map();
    for (const c of said) last.set(c.id, c);
    assert.deepStrictEqual([...last.keys()].sort(), [...finalText.keys()].sort(), 'one card per harness line, none missing, none invented');
    for (const [id, text] of finalText) assert.equal(last.get(id).title, text, id + ' shows the harness\'s own words');
    for (const c of last.values()) assert.equal(c.tone, c.level === 'hit' ? 'warn' : String(c.code).startsWith('held_') ? 'good' : 'info', c.id);
  });

  test(market + ' desk, every group owned: nothing is said twice; a day row is said again only with new words, on its own card', () => {
    const { mine, store, seen, said } = replay(market, FULL);
    const byId = new Map();
    for (const c of said) { if (!byId.has(c.id)) byId.set(c.id, []); byId.get(c.id).push(c.title); }
    for (const [id, titles] of byId) {
      assert.equal(new Set(titles).size, titles.length, id + ' never says the same words twice');
      if (titles.length > 1) assert.ok(H.REPLACED.some((code) => id.endsWith('|' + code + '|info')), id + ' is a day row, the only kind that is replaced');
    }
    const dayRows = mine.filter((r) => r.code === 'day' && r.text !== EARLIER);
    for (const d of dayRows) assert.deepStrictEqual(byId.get('hl-' + H.lineKey(d)), [EARLIER, d.text], 'the day card is replaced in place, earliest sum first');
    // A poll that brings nothing new, and the whole store read again after a restart, say nothing.
    assert.deepStrictEqual(H.fold(seen, bridge.linesAfter(store, seen.cursor), FULL, Date.now(), DESKS[market]).show, []);
    assert.deepStrictEqual(H.fold(JSON.parse(JSON.stringify(seen)), store, FULL, Date.now(), DESKS[market]).show, []);
  });
}

test('every group owned: every code in the recording is shown, and every desk twin of every group is silent', () => {
  for (const c of new Set(ROWS.map((r) => r.code))) assert.equal(H.shown(c, FULL), true, c);
  for (const [g, v] of Object.entries(H.GROUPS)) for (const t of v.twins) assert.equal(H.deskTwinSilent(t, FULL), true, g + ' -> ' + t);
});

test('nothing owned (a desk before the hand-over): only the lines with no desk twin show, so the desk still never says a thing twice', () => {
  const { said } = replay('futures', []);
  for (const c of said) assert.equal(H.groupOf(c.code), null, c.code + ' has no desk twin');
  assert.ok(said.length > 0, 'context, flip, gave_back, held_loser ... show from day one');
});

// The check the build file asks for before each flip ("grep that the group's twins really have a call site"), made
// permanent: a twin either has its silence call on the v3 desk, or names no alarm there.
const SRC = {
  server: read(APP, 'server.js'),
  ws: read(KIT, 'live-ws.js'),
  real: read(KIT, 'v3-real.jsx'),
  patterns: read(APP, 'mistake-patterns.js'),
};
const WIRED = {
  F1: () => /if \(!harnessTwinSilent\('F1'\)\) broadcast\(\{ type: 'mistake-pattern', pattern: 'F1'/.test(SRC.server),
  'F2:rapid-reentry': () => /if \(!harnessTwinSilent\('F2:' \+ f2\.kind\)\)/.test(SRC.server) && /kind: 'rapid-reentry'/.test(SRC.patterns),
  'F2:consecutive-losses': () => /if \(!harnessTwinSilent\('F2:' \+ f2\.kind\)\)/.test(SRC.server) && /kind: 'consecutive-losses'/.test(SRC.patterns),
  F3: () => /if \(!harnessTwinSilent\('F3'\)\) broadcast/.test(SRC.server),
  F4: () => /if \(!harnessTwinSilent\('F4'\)\) broadcast/.test(SRC.server),
  'card:stop': () => /!twinSilent\('card:stop'\)\) curTrade\.rules/.test(SRC.ws) && /if \(et === 'no-stop' && twinSilent\('card:stop'\)\) break;/.test(SRC.ws),
  'card:size': () => /!twinSilent\('card:size'\)\) curTrade\.rules/.test(SRC.ws) && /ev\.mode === 'alarm-only' && twinSilent\('card:size'\)/.test(SRC.ws),
  'card:pts': () => /else if \(twinSilent\('card:pts'\)\)/.test(SRC.ws),
  'closed:payout': () => /twinSilent\('closed:payout'\) \/\* day owned/.test(SRC.ws),
  'day-stop-banner': () => /window\.PPTwinSilent\('day-stop-banner'\)\)return null;/.test(SRC.real),
};
// Checked 26 Nov 2026: the classic desk's banners. A cloud desk serves only the v3 page (classic-redirect.js).
const NO_V3_ALARM = ['cooldown-banner', 'revenge-banner', 'trade-cap', 'size-up-banner', 'size-freeze', 'max-hold', 'streak-gate', 'size-violation', 'giveback-banner', 'loss-ratchet'];

test('every desk twin is either silenced by a real call site on the v3 desk, or names no alarm there', () => {
  const twins = [...new Set(Object.values(H.GROUPS).flatMap((v) => v.twins))].sort();
  assert.deepStrictEqual(twins, [...Object.keys(WIRED), ...NO_V3_ALARM].sort(), 'every twin is in exactly one list');
  for (const [t, ok] of Object.entries(WIRED)) assert.ok(ok(), t + ' has its silence call');
  // A name with no alarm must stay that way: if a v3 guard is ever given one of these names, it has to be wired first.
  const kit = fs.readdirSync(KIT).filter((f) => /\.(js|jsx|html)$/.test(f)).map((f) => read(KIT, f)).join('\n');
  for (const t of NO_V3_ALARM) {
    assert.ok(!SRC.server.includes("'" + t + "'") && !SRC.server.includes('"' + t + '"'), t + ' is not an alarm name in server.js');
    assert.ok(!kit.includes(t), t + ' is not used on the v3 desk');
  }
  // A cloud desk never serves the classic page, whose banners those were.
  assert.equal(require('../classic-redirect').classicRedirect('/', true), '/live/');
});
