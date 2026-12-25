'use strict';
// Desk-harness step 2 (2026-11-24): the harness's lines in the desk chat, never twice.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../harness-lines');

const L = (trade_id, code, level, at, extra = {}) => ({ account: 'Sim101', day: '2026-11-24', trade_id, code, level, text: code + ' text', until: null, at, ...extra });
const NOW = Date.parse('2026-11-24T15:00:00Z');

test('a code with no desk twin shows from day one; a twinned code waits until its group is owned', () => {
  for (const c of ['quick_exit', 'flip', 'added_to_loser', 'held_loser', 'held_plan', 'risk', 'gave_back', 'plan_stop', 'past_plan', 'pnl_unknown', 'missed', 'fleet', 'context', 'ask'])
    assert.equal(H.shown(c, []), true, c);
  for (const c of ['break', 'revenge', 'trade_count', 'size_up', 'no_stop', 'stop_removed', 'stop_widened', 'long_hold', 'loss_streak', 'day_stop', 'size_cap', 'giveback', 'ratchet', 'wins_cap', 'rr', 'churn', 'day'])
    assert.equal(H.shown(c, []), false, c);
  assert.equal(H.shown('revenge', ['revenge']), true);
  assert.equal(H.shown('held_break', ['revenge']), true, 'a group shows all its codes');
  assert.equal(H.shown('break', ['revenge']), false, 'and only its own');
  assert.equal(H.shown('revenge', ['nonsense', 42]), false, 'unknown groups are ignored');
});

test('owning a group silences exactly its desk twins', () => {
  assert.equal(H.deskTwinSilent('cooldown-banner', []), false);
  assert.equal(H.deskTwinSilent('cooldown-banner', ['break']), true);
  assert.equal(H.deskTwinSilent('F2:rapid-reentry', ['break']), false);
  assert.equal(H.deskTwinSilent('F2:rapid-reentry', ['revenge']), true);
  assert.equal(H.deskTwinSilent('day-stop-banner', ['day_stop']), true);
  for (const [g, v] of Object.entries(H.GROUPS)) for (const t of v.twins) assert.equal(H.deskTwinSilent(t, [g]), true, g + ' -> ' + t);
});

test('fold: each line once; hidden lines are marked seen too, so a later flip never replays them', () => {
  const lines = [L('t1', 'revenge', 'hit', '2026-11-24T14:02:00Z'), L('t1', 'quick_exit', 'info', '2026-11-24T14:03:00Z')];
  let r = H.fold(null, lines, [], NOW);
  assert.deepEqual(r.show.map((c) => c.code), ['quick_exit']);
  assert.equal(r.seen.cursor, '2026-11-24T14:03:00Z');
  r = H.fold(r.seen, lines, ['revenge'], NOW);
  assert.deepEqual(r.show, [], 'already seen, even though revenge is owned now');
  r = H.fold(r.seen, [L('t2', 'revenge', 'hit', '2026-11-24T14:10:00Z')], ['revenge'], NOW);
  assert.deepEqual(r.show.map((c) => [c.code, c.tone]), [['revenge', 'warn']]);
});

test('cards: a stable id per (trade, code, level), the line\'s own text, another account named in front', () => {
  const c = H.cardFor(L('t1', 'held_break', 'info', '2026-11-24T14:00:00Z', { text: 'Held: waited 11 min after a $40 loss.' }), 'Sim101');
  assert.deepEqual([c.id, c.title, c.tone], ['hl-t1|held_break|info', 'Held: waited 11 min after a $40 loss.', 'good']);
  assert.equal(H.cardFor(L('t9', 'flip', 'info', 'x', { account: 'APEX-2' }), 'Sim101').title, 'APEX-2: flip text');
});

test('recent keeps the shown cards of the last two days for a page that opens later', () => {
  const r = H.fold({ cursor: null, keys: [], recent: [{ id: 'old', at: '2026-11-20T10:00:00Z' }] }, [L('t1', 'flip', 'info', '2026-11-24T14:00:00Z')], [], NOW);
  assert.deepEqual(r.seen.recent.map((c) => c.id), ['hl-t1|flip|info']);
});

test('malformed lines are skipped without breaking the fold', () => {
  const r = H.fold({}, [null, { trade_id: 'x' }, L('t1', 'ask', 'info', 7)], [], NOW);
  assert.deepEqual(r.show, []);
});

test('wiring: the desk pulls every 5 s on cloud desks, seeds silently, replays recent to a new page; v3 renders the card', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(server, /async function pullHarnessLines\(\)[\s\S]{0,200}if \(!CLOUD_DESK \|\| typeof mcpBridge\.harnessLines !== 'function'\) return;/);
  // N7: the live broadcast also carries `notice` (harness-notice.test.js)
  // One brain, Phase H (2026-11-26): a stage line is Maru's bubble (maru.test.js), every other line is a harness-line card.
  assert.match(server, /if \(seed\) return;\n(  \/\/ .*\n)*  const stages = r\.show\.filter\(\(c\) => maru\.isStage\(c\)\);[\s\S]{0,400}  for \(const card of r\.show\) if \(!maru\.isStage\(card\)\) broadcast\(\{ type: 'harness-line', card, notice: harnessLines\.noticeFor\(card\) \}\);/);
  assert.match(server, /const t = setInterval\(tick, 5000\);/);
  assert.match(server, /startHarnessLines\(\); \/\/ desk-harness step 2/);
  assert.match(server, /for \(const card of today\) if \(!maru\.isStage\(card\)\) send\(ws, \{ type: 'harness-line', card, replay: true \}\);/);
  const ws = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  assert.match(ws, /case 'harness-line':\s*if \(m\.card && m\.card\.id && m\.card\.title\) thread\(\{ id: m\.card\.id,/);
  const adapter = fs.readFileSync(path.join(__dirname, '..', 'nt8-tool-adapter.js'), 'utf8');
  assert.match(adapter, /warnings: \(after\) => call\('GET', '\/warnings'/);
});

test('shipped rules: harnessOwns is empty everywhere (Anoop flips one group at a time)', () => {
  for (const f of ['rules.json', '../cloud/desk/rules.starter.json', '../cloud/desk/rules.starter.forex.json'])
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).harnessOwns, [], f);
});

test('clean start: a page that opens gets the cards of the current trading day only', () => {
  const H2 = require('../harness-lines');
  const cards = [{ id: 'a', day: '2026-11-23' }, { id: 'b', day: '2026-11-24' }, { id: 'c', day: '2026-11-24T00:00:00' }, { id: 'd' }];
  assert.deepStrictEqual(H2.forDay(cards, '2026-11-24').map((c) => c.id), ['b', 'c', 'd']);
  assert.deepStrictEqual(H2.forDay(null, '2026-11-24'), []);
  const server = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("require('./harness-lines').forDay(harnessSeen.recent, require('./core/day-rollup').tradingDayKey(Date.now()))"));
});

// Phase F (2026-11-26): the day rows (day, payout) are ONE row per account and day that the harness replaces as the day
// goes on (connector-ingest upserts them with a new `at`). Before this the desk said each key once, so once the day group
// was owned the trader would have read the morning's first sum all day.
test('fold: a day row with new text is said again under the same card id; the same text never repeats', () => {
  const D = (text, at) => L('day:2026-11-24', 'day', 'info', at, { text });
  let r = H.fold(null, [D('Today: held 0, slipped 1.', '2026-11-24T14:00:00Z')], ['day'], NOW);
  assert.deepEqual(r.show.map((c) => [c.id, c.title]), [['hl-day:2026-11-24|day|info', 'Today: held 0, slipped 1.']]);
  r = H.fold(r.seen, [D('Today: held 0, slipped 1.', '2026-11-24T14:01:00Z')], ['day'], NOW);
  assert.deepEqual(r.show, [], 'same text, new at: nothing new to say');
  r = H.fold(r.seen, [D('Today: held 1, slipped 1.', '2026-11-24T14:05:00Z')], ['day'], NOW);
  assert.deepEqual(r.show.map((c) => [c.id, c.title]), [['hl-day:2026-11-24|day|info', 'Today: held 1, slipped 1.']], 'the chat replaces the card (same id)');
  assert.deepEqual(r.seen.recent.filter((c) => c.code === 'day').map((c) => c.title), ['Today: held 1, slipped 1.'], 'a page that opens later gets one day card, the newest');
  // A restart (the seen state is saved as JSON) does not say it again.
  r = H.fold(JSON.parse(JSON.stringify(r.seen)), [D('Today: held 1, slipped 1.', '2026-11-24T14:05:00Z')], ['day'], NOW);
  assert.deepEqual(r.show, []);
  // Two versions in one read: only the newer one is said.
  r = H.fold(r.seen, [D('Today: held 2, slipped 1.', '2026-11-24T14:06:00Z'), D('Today: held 2, slipped 2.', '2026-11-24T14:07:00Z')], ['day'], NOW);
  assert.deepEqual(r.show.map((c) => c.title), ['Today: held 2, slipped 2.']);
});

test('fold: only the day rows are replaced; any other line keeps being said once, whatever its text', () => {
  assert.deepEqual([...H.REPLACED], ['day', 'payout']);
  let r = H.fold(null, [L('t1', 'size_cap', 'hit', '2026-11-24T14:00:00Z', { text: 'Size 3. Your max size is 2.' })], ['size_cap'], NOW);
  assert.equal(r.show.length, 1);
  r = H.fold(r.seen, [L('t1', 'size_cap', 'hit', '2026-11-24T14:02:00Z', { text: 'Size 4. Your max size is 2.' })], ['size_cap'], NOW);
  assert.deepEqual(r.show, [], 'a trade line is never re-said');
  // A day row hidden while its group is not owned is still remembered, so a flip never replays it.
  r = H.fold(null, [L('day:2026-11-24', 'payout', 'info', '2026-11-24T14:00:00Z', { text: 'Target: $900 to go.' })], [], NOW);
  assert.deepEqual(r.show, []);
  r = H.fold(r.seen, [L('day:2026-11-24', 'payout', 'info', '2026-11-24T14:01:00Z', { text: 'Target: $900 to go.' })], ['day'], NOW);
  assert.deepEqual(r.show, [], 'owned now, but the text has not changed since it was seen');
  r = H.fold(r.seen, [L('day:2026-11-24', 'payout', 'info', '2026-11-24T14:09:00Z', { text: 'Target: $700 to go.' })], ['day'], NOW);
  assert.deepEqual(r.show.map((c) => c.title), ['Target: $700 to go.']);
});
