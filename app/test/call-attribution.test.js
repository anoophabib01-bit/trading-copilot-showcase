'use strict';
// ── every paid call must say which surface spent it ──────────────────────────
//
// M0 of JEV_GAP_PLAN.md (2026-10-02). Anoop: "Use more of JEV API and less of
// dependence of deepseek API overall."
//
// THE PROBLEM THIS EXISTS FOR. That instruction was unanswerable when it was
// given. DATA/token-usage.jsonl held 1,256 DeepSeek calls and 15,504,967 input
// tokens, and not one row said WHICH surface spent them — chat, a debate agent,
// the Judge, THE LOOP, the Scalper, voice and both coaches all landed in one
// anonymous pile. On the other side, DATA/typesafe/calls.jsonl recorded Jev's
// usage as nothing at all: the transport returned input/output tokens and a real
// `cost` on every call and no ledger-writing site wrote it down, so all 406 rows
// read 0/0/0.
//
// So the cheap vendor had no numbers and the expensive one had no owner. You
// cannot reduce what you cannot attribute, and you cannot claim a saving you
// cannot measure.
//
// WHY A UNIT TEST AND NOT JUST THE FIX. An untagged call site is invisible to
// every other check: it logs happily, the server starts, nothing throws, and the
// row simply joins the anonymous pile. The only thing that catches it is reading
// the call sites, which is what this file does. A new agent path added without a
// feature tag is now a red test rather than a hole in the cost report.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const GROQ = fs.readFileSync(path.join(APP, 'groq-agent.js'), 'utf8');
const LOGGER = fs.readFileSync(path.join(APP, 'call-logger.js'), 'utf8');

/**
 * Every `groqAgent.stream(` occurrence in server.js, with the slice of source
 * that follows it. Deliberately textual: the point is to audit the call sites as
 * written, not to execute them.
 */
function streamSites() {
  const out = [];
  const needle = 'groqAgent.stream(';
  let i = SERVER.indexOf(needle);
  while (i !== -1) {
    const lineStart = SERVER.lastIndexOf('\n', i) + 1;
    const before = SERVER.slice(lineStart, i);
    // server.js discusses stream() in prose a dozen times ("when all nine call
    // sites moved here", "passes its .signal into groqAgent.stream()"). A comment
    // spends nothing, so only real code counts — otherwise this test demands a
    // feature tag on a sentence.
    const isComment = /^\s*(\/\/|\*|\/\*)/.test(before);
    if (!isComment) {
      out.push({ lineNo: SERVER.slice(0, i).split('\n').length, body: SERVER.slice(i, i + 1400) });
    }
    i = SERVER.indexOf(needle, i + needle.length);
  }
  return out;
}

test('every groqAgent.stream() call site names the surface that is spending', () => {
  const sites = streamSites();
  assert.ok(sites.length >= 11, 'expected at least the 11 known agent paths, found ' + sites.length);

  const untagged = sites
    // The opts object is within a few lines of the call; a feature tag further
    // away than that is in some nested object and would not be read by stream().
    .filter((s) => !/feature:\s*'[a-z0-9-]+'/.test(s.body.slice(0, 700)))
    .map((s) => 'server.js:' + s.lineNo);

  assert.deepStrictEqual(untagged, [],
    'these call sites spend DeepSeek tokens without saying which surface they are: '
    + untagged.join(', ') + '. Add `feature: \'<name>\'` to the opts object — '
    + 'an untagged call lands in DATA/token-usage.jsonl with feature:null and '
    + 'becomes unattributable spend, which is the gap M0 of JEV_GAP_PLAN.md closed.');
});

test('feature names are distinct, so two surfaces cannot share one cost bucket', () => {
  const names = (SERVER.match(/feature:\s*'([a-z0-9-]+)'/g) || [])
    .map((m) => m.replace(/.*'([a-z0-9-]+)'.*/, '$1'));
  const seen = new Set();
  const dupes = [];
  for (const n of names) {
    if (seen.has(n)) dupes.push(n);
    seen.add(n);
  }
  assert.deepStrictEqual(dupes, [],
    'duplicate feature tag(s): ' + dupes.join(', ') + '. Two call sites sharing a '
    + 'name merge in the report, which hides whichever one is cheaper.');
  // The named surfaces that existed when M0 landed. A rename is fine; losing one
  // silently is not, because the report would simply stop showing that cost.
  for (const expected of ['chat', 'loop', 'jessi-tools', 'debate-agent', 'judge',
    'ict-po3', 'post-session', 'scalper', 'voice',
    'trade-coach-prose', 'day-coach-prose']) {
    assert.ok(seen.has(expected), 'the "' + expected + '" surface lost its feature tag');
  }
});

test('the tag survives the whole path from opts to disk', () => {
  // Three links, each of which has to hold or the tag is dropped silently. The
  // middle one is the easy one to forget: stream() reads a long list of opts by
  // destructuring and `feature` is deliberately NOT in it (it is only needed at
  // the log call), so it must be read as opts.feature.
  assert.match(GROQ, /feature:\s*opts\.feature\s*\|\|\s*null/,
    'groq-agent.js must pass opts.feature into callLogger.logCall');
  assert.match(LOGGER, /function logCall\(\{[^}]*\bfeature\b/,
    'call-logger.js logCall must accept a feature argument');
  assert.match(LOGGER, /feature:\s*feature\s*\|\|\s*null/,
    'call-logger.js must persist feature on the ledger row');
});

test('Jev records the token usage and cost its transport already returns', () => {
  // The mirror of the above for the cheap vendor. normalizeResponse() has always
  // carried `usage` out of the response; usageOf() is what turns it into a row
  // field, and these are the three modules that write Jev ledger rows.
  const client = require('../typesafe-client.js');
  assert.strictEqual(typeof client.usageOf, 'function', 'typesafe-client must export usageOf');

  // Both backends' spellings, plus OpenRouter's cost field.
  assert.deepStrictEqual(client.usageOf({ usage: { input_tokens: 90, output_tokens: 4, cost: 0.0012 } }),
    { inTok: 90, outTok: 4, costUsd: 0.0012 });
  assert.deepStrictEqual(client.usageOf({ usage: { prompt_tokens: 7, completion_tokens: 1 } }),
    { inTok: 7, outTok: 1 });

  // ABSENT IS NOT ZERO. A zero here would read as "this call was free" rather
  // than "this was never measured", and the report would then quietly average
  // real costs against fabricated ones.
  assert.strictEqual(client.usageOf({}), null, 'no usage must be null, not zeros');
  assert.strictEqual(client.usageOf({ usage: {} }), null, 'an empty usage object must be null');
  assert.strictEqual(client.usageOf(null), null);

  const battery = fs.readFileSync(path.join(APP, 'typesafe-battery.js'), 'utf8');
  const inTrade = fs.readFileSync(path.join(APP, 'in-trade.js'), 'utf8');
  for (const [name, src] of [['typesafe-battery.js', battery], ['in-trade.js', inTrade]]) {
    assert.match(src, /out\.usage\s*=\s*client\.usageOf\(raw\)/, name + ' must shape usage out of the raw answer');
    assert.match(src, /usage:\s*r\.usage\s*\|\|\s*null/, name + ' ledgerRow must emit usage');
  }
  // The two sites in server.js that build their own Jev ledger rows.
  const sites = SERVER.match(/usage:\s*typesafeClient\.usageOf\(raw\)/g) || [];
  assert.ok(sites.length >= 2,
    'the router and voice ledger rows must both record usage; found ' + sites.length);
});

test('the spend report exists and reads both ledgers without touching state', () => {
  const report = fs.readFileSync(path.join(APP, 'scripts', 'spend-report.js'), 'utf8');
  assert.match(report, /token-usage\.jsonl/, 'must read the DeepSeek ledger');
  assert.match(report, /calls\.jsonl/, 'must read the Jev ledger');
  // Read-only by construction: a cost report that can write is a cost report
  // nobody dares run on a live trading day.
  for (const forbidden of ['writeFileSync', 'appendFileSync', 'unlinkSync', 'mkdirSync']) {
    assert.ok(!report.includes(forbidden), 'spend-report.js must not ' + forbidden + ' — it is read-only');
  }
});
