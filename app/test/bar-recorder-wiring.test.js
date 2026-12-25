'use strict';
// ── bar-recorder-wiring.test.js (2026-09-22) ───────────────────────────────
// bar-recorder.js is pure and its own test file proves it merges correctly.
// This file proves the CALLER hands it real bars — the failure that actually
// happened. For ~3 weeks runBarRecorder fetched 300 bars on every single run
// and passed the MCP envelope, not the payload, into mergePull; the pull was
// rejected as "Empty pull", and the startup repair above it reported the
// growing gap as history TradingView refuses to serve. Nothing raised an
// alarm, because a recorder that reads no bars and a market with no bars
// produced the same message.
//
// Assertions use plain substring matching rather than regexes on purpose:
// these lines contain parentheses and brackets, and an escaping slip in a
// regex would silently weaken the assertion instead of failing.
//
// Same convention as date-anchor.test.js and autonomy-exec-wiring.test.js:
// read server.js as source and assert on the shape of the wiring, since
// server.js has no importable entry point.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

// The body of runBarRecorder only, so an assertion cannot be satisfied by an
// unrelated part of a 17,000-line file.
function recorderBody() {
  const start = src.indexOf('async function runBarRecorder(');
  assert.ok(start > 0, 'runBarRecorder is gone — the daily series would stop growing silently');
  const end = src.indexOf('// ── PROTOCOL: bar-record self-repair on startup', start);
  assert.ok(end > start, 'could not find the end of runBarRecorder');
  return src.slice(start, end);
}

// Strip line comments before asserting something is ABSENT. runBarRecorder's
// comments deliberately quote the broken lines they replaced, so a naive
// "does not contain" fails on the explanation rather than on real code — which
// is exactly what happened the first time this file ran.
function codeOnly(text) {
  return text.split('\n').map(function (l) {
    const i = l.indexOf('//');
    return i === -1 ? l : l.slice(0, i);
  }).join('\n');
}

test('the OHLCV read goes through parseToolResult, not a bare JSON.parse of the envelope', () => {
  const body = recorderBody();
  assert.ok(body.includes('parseToolResult(raw)'),
    'the tool result must be unwrapped from the MCP envelope');
  assert.ok(!codeOnly(body).includes("typeof raw === 'string' ? JSON.parse(raw) : raw"),
    'this exact line handed the envelope to mergePull and rejected every pull for three weeks');
});

test('the chart timeframe is read through parseToolResult too, so the restore actually runs', () => {
  const body = recorderBody();
  assert.ok(!codeOnly(body).includes("typeof st === 'string' ? JSON.parse(st) : st"),
    'reading the resolution off the envelope left original null, so the chart was never restored');
  assert.ok(body.includes('if (original)'), 'the restore must stay guarded');
  assert.ok(body.includes('COULD NOT RESTORE'), 'a failed restore must still be reported');
});

test('an unrecognised tool-response shape is an ERROR, not an empty market', () => {
  const body = recorderBody();
  assert.ok(body.includes('no bars array in the tool result'),
    'the old || parsed fallback turned "I do not understand this" into "there were no bars"');
  assert.ok(!codeOnly(body).includes('parsed.bars || parsed.data || parsed)'),
    'the silent fallback must be gone');
  assert.ok(body.includes('parsed.success === false'), 'a failed tool call must be reported as a failure');
});

test('volume survives the read — extractBarsArray would drop it', () => {
  const body = recorderBody();
  assert.ok(!codeOnly(body).includes('extractBarsArray('),
    'extractBarsArray maps to time/open/high/low/close and drops volume, which cannot be re-fetched');
});

test('the timeframe switch is verified by polling, not by a blind sleep', () => {
  const body = recorderBody();
  assert.ok(body.includes('timeframeMatches(st && (st.resolution || st.timeframe), spec.tf)'),
    'the recorder must confirm the chart actually switched before reading');
});

test('a permanent hole is reported, not merged in silence', () => {
  const body = recorderBody();
  assert.ok(body.includes('merged.notableGap'), 'a notable gap must be acted on');
  assert.ok(body.includes('SERIES GAP'), 'and it must say so in the log');
});

test('BAR_TFS records 5m and 15m, and NOT 1m', () => {
  const i = src.indexOf('const BAR_TFS = ');
  assert.ok(i > 0, 'BAR_TFS is gone');
  const line = src.slice(i, src.indexOf(';', i));
  assert.ok(line.includes("tf: '5'"), '5m must stay');
  assert.ok(line.includes("tf: '15'"), '15m was added 2026-09-22 at Anoop request');
  assert.ok(!line.includes("tf: '1'"),
    '1m cannot be kept continuous by a once-daily pull — see the comment above BAR_TFS');
});

test('the 1m exclusion carries its reason next to the constant', () => {
  const i = src.indexOf('const BAR_TFS = ');
  const above = src.slice(Math.max(0, i - 2800), i);
  assert.ok(above.includes('CANNOT at 1m'), 'the arithmetic must be stated where the next person will read it');
  assert.ok(above.includes('5.0 hours'), 'the measured reach is the reason, so it must be quoted');
  assert.ok(above.toLowerCase().includes('archive'), 'the archive poller must be named as what covers 1m instead');
});

test('the daily schedule and the self-repair both still exist', () => {
  assert.ok(src.includes("runBarRecorder('scheduled')"), 'the daily pull must still be scheduled');
  assert.ok(src.includes("runBarRecordSelfRepair('startup')"), 'and the startup repair must still run');
});

test('the archive poller is wired for 1m, 5m and 15m', () => {
  assert.ok(src.includes('archiveSchedule.resolveSchedule(getActiveRules())'),
    'the only scheduled archiver must remain wired');
  const rules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
  const ap = rules.archivePoll || {};
  assert.equal(ap.enabled, true, 'the archive poller is what actually gathers 1m/5m/15m — it must be on');
  const tfs = (ap.timeframes || []).map(function (t) { return String(t.tf); });
  ['1', '5', '15'].forEach(function (want) {
    assert.ok(tfs.includes(want), 'archivePoll must cover ' + want + 'm');
  });
});

test('every archivePoll entry is gap-free: the interval never exceeds what one pull re-reads', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
  const AS = require('../archive-schedule');
  const s = AS.resolveSchedule(rules);
  assert.equal(s.refused.length, 0,
    'a refused entry would leave a permanent hole: ' + JSON.stringify(s.refused));
  s.entries.forEach(function (e) {
    assert.ok(e.gapFree, AS.describeEntry(e) + ' is NOT gap-free');
    assert.ok(e.overlapFactor >= 2, AS.describeEntry(e) + ' overlaps its own interval by less than 2x');
  });
});
