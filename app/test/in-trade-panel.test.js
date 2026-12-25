'use strict';
// ── the IN TRADE panel's contract ───────────────────────────────────────────
//
// J1 of JEV_GAP_PLAN.md (2026-10-02).
//
// THE BUG THIS EXISTS FOR. The server has broadcast a rich IN TRADE payload since
// 2026-09-22 — entry, stop, target, r, openPnl, heldMin, hasLevels, jev, psych —
// and the renderer read exactly TWO of its fields (stateLabel, line) and threw
// the other nine away. So the data to answer "am I in a good or bad trade" was
// already on the wire, every tick, and nothing displayed it. Nothing failed,
// nothing logged, and the surface simply under-reported for six weeks.
//
// That is invisible to every other check in this repo: the server serialises the
// field, the client receives it, no exception is thrown, and a human reading
// either side alone sees nothing wrong. Only comparing the two catches it — which
// is what this file does. A field added to the broadcast and forgotten in the UI
// is now a red test rather than a quietly missing number.
//
// Same family as test/renderer-scripts.test.js: assert the INVARIANT across a
// boundary the suite cannot otherwise see.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const PANEL = fs.readFileSync(path.join(APP, 'renderer', 'in-trade-panel.js'), 'utf8');
// 2026-11-04: the V3 Strip's Trade Cockpit is the other reader of the tick (as T.field).
const STRIP = fs.readFileSync(path.join(APP, 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-strip.jsx'), 'utf8');
const APPJS = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(APP, 'renderer', 'index.html'), 'utf8');

/** The field names inTradeSnapshot() puts on the wire. */
function snapshotFields() {
  const i = SERVER.indexOf('function inTradeSnapshot(');
  assert.ok(i > 0, 'server.js must build the payload in one place — inTradeSnapshot()');
  const body = SERVER.slice(i, SERVER.indexOf('\nasync function inTradeTick()', i));
  // Keys of the returned literal, ignoring anything inside a comment.
  return body.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .map((l) => (l.match(/^\s{4}([A-Za-z][\w]*)\s*:/) || [])[1])
    .filter(Boolean);
}

test('inTradeSnapshot is the single builder for both emitters', () => {
  // One builder, two emitters: the silent tick and the spoken transition. Two
  // separate literals could drift, and then the panel and the chat line would
  // disagree about the same trade.
  // The declaration shares the same argument list, so exclude it: we are counting
  // emitters, not occurrences.
  const calls = SERVER.match(/(?<!function )inTradeSnapshot\(thesis, live, step, cfg\)/g) || [];
  assert.strictEqual(calls.length, 2,
    'expected exactly two emitters (the 5s tick and the spoken transition), found ' + calls.length);
});

test('every field the server broadcasts is actually read by the panel', () => {
  const fields = snapshotFields();
  assert.ok(fields.length >= 15, 'expected the full payload, found ' + fields.length + ': ' + fields.join(','));

  // Three are deliberately not the panel's to render:
  //   type — the envelope, matched rather than displayed.
  //   line — chat's composed sentence. The panel renders `reason` plus the typed
  //          answers, which is the same information with structure.
  //   at   — the server's own stamp. The panel measures staleness from ARRIVAL
  //          time instead, because the failure it exists to report is the one
  //          where messages STOP: a server stamp cannot detect its own silence.
  //          A replayed payload is marked `restored` rather than judged by `at`.
  const notForThePanel = new Set(['type', 'line', 'at']);
  const unread = fields.filter((f) => !notForThePanel.has(f) && !new RegExp('\\b(last|msg)\\.' + f + '\\b').test(PANEL) && !new RegExp('\\bT\\.' + f + '\\b').test(STRIP));

  assert.deepStrictEqual(unread, [],
    'the server sends these and the panel never reads them: ' + unread.join(', ')
    + '. That is the exact bug J1 fixed — nine fields were on the wire and two were '
    + 'rendered, so the data to answer "good trade or bad" was present and invisible. '
    + 'Render the field or remove it from inTradeSnapshot().');
});

test('current R and peak R are both sent, and never collapsed into one', () => {
  const fields = snapshotFields();
  for (const f of ['r', 'peakR', 'giveBackR', 'hasLevels']) {
    assert.ok(fields.includes(f), 'the payload must carry ' + f);
  }
  // The live defect this fixed: the phone's advisories block reported
  // inTradeState.peakR under the key `r`. A trade that ran to +1.5R and gave it
  // all back therefore read +1.5R on the phone while the desk said "weakening" —
  // the one sentence the feature exists to say, inverted.
  // Comments are stripped first: the corrected call site quotes the old line in
  // its own explanation, and a test that reads prose as code fails on its own fix.
  const code = SERVER.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.ok(!/\br:\s*inTradeState\.peakR\b/.test(code),
    'a surface is reporting peakR under the name r — current and peak must stay distinct');
});

test('the panel refuses to invent an R when no stop was recorded', () => {
  // 96% of 280 live reads had no computable R, because the order carried no stop
  // the app could verify. A panel that printed "0.00R" there would be inventing a
  // measurement, which is worse than a blank.
  assert.match(PANEL, /last\.hasLevels/, 'the panel must branch on hasLevels before showing R');
  assert.match(PANEL, /no stop on file/, 'it must say so in words rather than render a blank or a zero');
});

test('no Jev confidence can reach the panel as a number', () => {
  // TYPESAFE_SPEC.md: a confidence is derived from how peaked a distribution is,
  // is not calibration, and must never be quoted to him as a chance. The server
  // already collapses each answer to firm/leaning/split; the panel must print
  // that word and a Score's legend label, never a numeric position.
  assert.ok(!/\.confidence/.test(PANEL), 'the panel must never read a confidence');
  assert.match(PANEL, /a\.band/, 'it should render the band word the server computed');
  assert.match(PANEL, /a\.level/, "a Score must render its legend label, not its number");
});

test('ticks never reach the chat pane', () => {
  // A 25-minute position produces ~300 ticks. Without this guard every one would
  // append a chat line — the exact failure the four-message cap exists to prevent
  // (THE LOOP fired 19 times on 2026-09-03 and that was already too much).
  const i = APPJS.indexOf('window.api.onInTrade((msg) => {');
  assert.ok(i > 0, 'app.js must still handle in-trade for the chat line');
  const handler = APPJS.slice(i, i + 1200);
  assert.match(handler, /if \(msg\.tick \|\| msg\.restored \|\| !msg\.state\) return;/,
    'the chat handler must drop ticks and restores, or a position spams the pane');
});

test('a tick costs no Jev call — the panel is free', () => {
  // The whole justification for a 5s surface. If the tick ever paid for a read,
  // IN TRADE would go from 280 calls in 13 days to several hundred per position
  // and eat the entire daily cap (G3 of the plan).
  const i = SERVER.indexOf('const tickPayload = inTradeSnapshot(');
  assert.ok(i > 0, 'the tick must build its payload from the snapshot');
  const before = SERVER.slice(SERVER.indexOf('async function inTradeTick()'), i);
  assert.ok(!/inTrade\.run\(/.test(before),
    'the tick broadcast must happen BEFORE any Jev call, and must not trigger one');
  // And it must precede the speak gate, or it is not a heartbeat at all.
  assert.ok(i < SERVER.indexOf('inTrade.shouldSpeak('),
    'the tick must be emitted before shouldSpeak() — otherwise it only fires when IN TRADE speaks, '
    + 'which is the four-times-per-trade behaviour J1 set out to fix');
});

test('a reload restores the panel down the same path a live payload takes', () => {
  assert.match(SERVER, /case 'in-trade-get':/, 'server.js must answer a restore request');
  assert.match(SERVER, /inTradeState\.lastBroadcast/, 'it must replay the last payload');
  // Flat must answer, not go silent: "nothing open" and "the watch is broken"
  // must never look the same — the guard-chip doctrine, applied to a panel.
  const i = SERVER.indexOf("case 'in-trade-get':");
  const body = SERVER.slice(i, i + 900);
  assert.match(body, /state: null/, 'a flat account must reply with an explicit no-position answer');
  assert.match(PANEL, /in-trade-get/, 'the panel must ask for it on ws:open');
});

test('the panel is mounted, and is its own file rather than more of app.js', () => {
  assert.match(INDEX, /<div id="in-trade-panel"/, 'index.html must carry the mount point');
  assert.match(INDEX, /<script src="in-trade-panel\.js"><\/script>/, 'index.html must load the module');
  // Not a parent-relative path: that is the 404 class test/renderer-scripts.test.js
  // exists for, and this file lives in renderer/ so it must be served plainly.
  assert.ok(!/src="\.\.\/in-trade-panel\.js"/.test(INDEX),
    'in-trade-panel.js lives in renderer/ — a ../ path would 404 silently');
});

test('the panel ages its own information', () => {
  // The failure it reports is the one where messages STOP. Rendering only on an
  // incoming message makes the panel exactly as honest as the last thing it was
  // told, and a frozen panel looks identical to a calm one.
  assert.match(PANEL, /STALE_MS/, 'the panel must define a staleness horizon');
  assert.match(PANEL, /setInterval\(/, 'it must re-render on its own clock');
  assert.match(PANEL, /not updating/, 'and say so in words when the feed has stopped');
});
