// node --test test/replay-banner.test.js
// 2026-11-18: the soak's futures replay desk was taken for Anoop's real account. A replay desk (PP_REPLAY=1) now says
// "Replay of <day> · test data, not your live account" in the Status Rail and starts its title with REPLAY.
// The owner's live app and customer desks share this code, so the main thing pinned here is that a live desk
// never shows any of it.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { replayNotice, replayTitle } = require('../renderer/design/ui_kits/payoutpartner/replay-banner.js');
const { buildPpState } = require('../pp-state');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const PAGE = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
const RAIL = fs.readFileSync(path.join(KIT, 'v3-rail.jsx'), 'utf8');
const slotCfg = { acctSlots: [{ id: 's1', name: 'Lucid 25K', size: '25K', stage: 'EVAL', brokerAccount: 'LFE99999999999999' }], activeSlotId: 's1', mode: 'eval' };

test('a live desk: no banner, title untouched', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-replay-'));
  const live = buildPpState(d, slotCfg, { brokerBalance: 24847.8, rules: {}, mode: 'eval' });
  assert.equal('replay' in live, false, 'pp-state carries no replay key on a live desk');
  assert.equal('replayDay' in live, false);
  // a stray day without the replay flag changes nothing
  assert.equal('replayDay' in buildPpState(d, slotCfg, { rules: {}, mode: 'eval', replay: false, replayDay: '2026-11-03' }), false);
  for (const s of [live, null, undefined, {}, { replay: false }, { replay: 'true' }, { replay: 1 }, { replayDay: '2026-11-03' }]) {
    assert.equal(replayNotice(s), null, JSON.stringify(s));
    assert.equal(replayTitle(PAGE, s), PAGE, 'title unchanged for ' + JSON.stringify(s));
  }
  assert.match(PAGE, /<title>PayoutPartner<\/title>/);
});

test('a replay desk: banner with the recorded day, title starts with REPLAY', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-replay-'));
  const st = buildPpState(d, slotCfg, { rules: {}, mode: 'eval', replay: true, replayDay: '2026-11-03' });
  assert.equal(st.replay, true);
  assert.equal(st.replayDay, '2026-11-03');
  assert.deepEqual(replayNotice(st), { head: 'Replay of 2026-11-03', body: 'test data, not your live account', titlePrefix: 'REPLAY 2026-11-03 · ' });
  assert.match(replayTitle(PAGE, st), /<title>REPLAY 2026-11-03 · PayoutPartner<\/title>/);
  // no day (forex-check fixtures): still a replay, just undated; a malformed day is not shown
  assert.equal(replayNotice({ replay: true }).head, 'Replay');
  assert.equal(replayNotice({ replay: true, replayDay: '<b>x</b>' }).head, 'Replay');
  assert.match(replayTitle(PAGE, { replay: true }), /<title>REPLAY · PayoutPartner<\/title>/);
});

test('wiring: the flag comes only from PP_REPLAY=1, and the page and rail use the notice', () => {
  assert.match(SRC, /replay: process\.env\.PP_REPLAY === '1',/);
  assert.match(SRC, /replayDay: process\.env\.PP_REPLAY === '1' \? \(process\.env\.PP_REPLAY_DAY \|\| null\) : null/);
  assert.match(SRC, /const replayPage = process\.env\.PP_REPLAY === '1' && path\.basename\(fp\) === 'Workspace live\.html';/);
  assert.match(SRC, /if \(replayPage\) html = require\('\.\/renderer\/design\/ui_kits\/payoutpartner\/replay-banner\.js'\)\.replayTitle\(/);
  assert.match(PAGE, /<script src="replay-banner\.js"><\/script>/);
  assert.match(RAIL, /const rp=window\.PPReplayNotice\?window\.PPReplayNotice\(window\.PP_SNAP\):null;/);
  assert.match(RAIL, /\{rp&&<div role="status" data-replay="1"/);
});
