// node --test test/journal-delta.test.js
// Step 4 of the post-soak plan (2026-11-20): the trade journal is 71% of every desk state and only changes when
// a trade does. journal-delta.js has the full story.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { journalVersion, applyJournalDelta } = require('../journal-delta');

const UI = path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8').replace(/\r\n/g, '\n');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');

const rows = [
  { iso: '2026-11-19', time: '14:02', side: 'LONG', qty: 2, sym: 'MNQ', pnl: -54, mistake: '—', pb: 'A' },
  { iso: '2026-11-19', time: '15:40', side: 'SHORT', qty: 2, sym: 'MNQ', pnl: 10, mistake: '—', pb: 'B' },
];
const state = () => ({ accounts: [{ balance: 1 }], today: { pnl: -44 }, journalTrades: JSON.parse(JSON.stringify(rows)) });

test('the same journal always has the same version', () => {
  assert.equal(journalVersion(rows), journalVersion(JSON.parse(JSON.stringify(rows))));
});

test('a closed trade changes the version', () => {
  assert.notEqual(journalVersion(rows), journalVersion(rows.concat([{ iso: '2026-11-20', pnl: 5 }])));
});

test('editing a tag on an OLD trade changes the version — a "newest trade" stamp would have missed this', () => {
  const edited = JSON.parse(JSON.stringify(rows));
  edited[0].mistake = 'oversized';
  assert.notEqual(journalVersion(rows), journalVersion(edited));
});

test('a reader that does not say what it holds gets the full journal, exactly as before', () => {
  for (const have of [undefined, null, '']) {
    const st = applyJournalDelta(state(), have);
    assert.deepEqual(st.journalTrades, rows, 'have=' + JSON.stringify(have));
    assert.equal(st.journalUnchanged, undefined);
    assert.equal(typeof st.journalVersion, 'string', 'every reply carries the version, so the next ask can use it');
  }
});

test('a reader that already holds this journal is not sent it again', () => {
  const st = applyJournalDelta(state(), journalVersion(rows));
  assert.equal('journalTrades' in st, false);
  assert.equal(st.journalUnchanged, true);
  assert.equal(st.journalVersion, journalVersion(rows));
  assert.equal(st.today.pnl, -44, 'everything else in the state is still sent');
});

test('a reader holding an OLD version gets the new journal in full', () => {
  const st = applyJournalDelta(state(), journalVersion([{ stale: true }]));
  assert.deepEqual(st.journalTrades, rows);
  assert.equal(st.journalUnchanged, undefined);
});

test('an EMPTY journal is always sent as is — dropping it would make the reply bigger, not smaller', () => {
  // Seen live on a fresh desk: [] is 2 bytes, the journalUnchanged flag is 24, so "lean" came out 5 bytes larger.
  const empty = { accounts: [], journalTrades: [] };
  const st = applyJournalDelta(empty, journalVersion([]));
  assert.deepEqual(st.journalTrades, []);
  assert.equal(st.journalUnchanged, undefined);
  const full = JSON.stringify(applyJournalDelta({ accounts: [], journalTrades: [] }, null)).length;
  assert.ok(JSON.stringify(st).length <= full, 'never larger than the full reply');
});

test('a state with no journal is passed through untouched', () => {
  const st = { accounts: [] };
  assert.equal(applyJournalDelta(st, 'abc'), st);
  assert.equal('journalVersion' in st, false);
});

test('on a real desk state, an unchanged journal cuts the reply by more than half', () => {
  const { buildPpState } = require('../pp-state');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-jd-'));
  const st = buildPpState(d, { acctSlots: [{ id: 's1', name: 'Sim101', size: '100K', stage: 'EVAL' }], activeSlotId: 's1', mode: 'eval' }, { rules: {}, mode: 'eval' });
  st.journalTrades = Array.from({ length: 400 }, (_, i) => ({ iso: '2026-10-01', time: '10:00', side: 'LONG', qty: 2, sym: 'MNQ', pnl: i, mistake: '—', pb: 'A', mae: '—', mfe: '—' }));
  const full = JSON.stringify(applyJournalDelta(JSON.parse(JSON.stringify(st)), null)).length;
  const lean = JSON.stringify(applyJournalDelta(JSON.parse(JSON.stringify(st)), journalVersion(st.journalTrades))).length;
  assert.ok(lean < full / 2, `lean ${lean} vs full ${full}`);
});

test('the server reads ?have= on /api/pp-state and applies the delta before replying', () => {
  const at = SERVER.indexOf("url === '/api/pp-state'");
  const block = SERVER.slice(at, SERVER.indexOf('res.end(JSON.stringify(st))', at));
  assert.match(block, /require\('\.\/journal-delta'\)\.applyJournalDelta\(st, new URLSearchParams\(String\(req\.url \|\| ''\)\.split\('\?'\)\[1\] \|\| ''\)\.get\('have'\)\)/);
});

test('the screen asks with the version it holds', () => {
  assert.match(read('live-ws.js'), /var have = window\.PP && window\.PP\.journalVersion;/);
  assert.match(read('live-ws.js'), /fetch\('\/api\/pp-state' \+ \(have \? '\?have=' \+ encodeURIComponent\(have\) : ''\)/);
});

test('the screen keeps its journal when told it is unchanged, and still clears it on an old-style reply', () => {
  const src = read('live-data.js');
  assert.match(src, /if \(Array\.isArray\(s\.journalTrades\)\) \{ PP\.journalTrades = s\.journalTrades; PP\.journalVersion = s\.journalVersion \|\| null; \}/);
  assert.match(src, /else if \(!s\.journalUnchanged\) \{ PP\.journalTrades = \[\]; PP\.journalVersion = null; \}/);
  assert.doesNotMatch(src, /PP\.journalTrades = s\.journalTrades \|\| \[\];/, 'the line that wiped the journal on every journal-less reply is gone');
});

test('the client flow end to end: full, then unchanged keeps it, then a new trade replaces it', () => {
  // The same three lines as PPApplyState, run against real replies, so the behaviour is exercised not just read.
  const PP = {};
  const apply = (s) => {
    if (Array.isArray(s.journalTrades)) { PP.journalTrades = s.journalTrades; PP.journalVersion = s.journalVersion || null; }
    else if (!s.journalUnchanged) { PP.journalTrades = []; PP.journalVersion = null; }
  };
  apply(applyJournalDelta(state(), undefined));
  assert.equal(PP.journalTrades.length, 2);
  apply(applyJournalDelta(state(), PP.journalVersion));
  assert.equal(PP.journalTrades.length, 2, 'an unchanged reply keeps the journal the screen already has');
  const next = state(); next.journalTrades.push({ iso: '2026-11-20', pnl: 7 });
  apply(applyJournalDelta(next, PP.journalVersion));
  assert.equal(PP.journalTrades.length, 3, 'a changed journal arrives in full');
});
