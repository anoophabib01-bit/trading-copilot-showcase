// docs-truth.test.js — the documentation is asserted, not trusted.
//
// WHY THIS FILE EXISTS. On 2026-10-01 an audit of the root docs found CLAUDE.md
// claiming server.js was "~4000 lines" when it was 20,164 (a 5x error), the test
// suite at "1729 tests" when it was 3,399, and two module paths that no longer
// pointed at anything (`DATA/lessons_log.json`, superseded by mind_log.json; and
// `provider-chain.test.js` without its test/ prefix). None of that was anyone's
// carelessness — numbers in prose rot the moment code lands, and nothing was
// watching. Every session in this repo reads the docs before touching code, so a
// stale figure is not a cosmetic problem: the 2026-08-05 incident recorded in
// CLAUDE.md is a whole debugging session spent editing a dead copy because a
// documented path was wrong.
//
// So the figures and paths are now ASSERTED. Drift becomes a red test at the
// moment it happens, discovered by whoever caused it, instead of a discovery made
// months later by someone planning work from a wrong number.
//
// THE TOLERANCES ARE DELIBERATELY LOOSE. The docs say "~20,160 lines" and "3,399
// tests" — approximations, and they should stay approximations, or every commit
// that adds a function turns this file red for no reason. 10% is wide enough that
// ordinary work never trips it and narrow enough that a 5x error cannot hide.
// If this test fails, the fix is to update the DOC, not to widen the tolerance.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const ROOT = path.join(APP, '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const CLAUDE_MD = read(path.join(ROOT, 'CLAUDE.md'));
const ARCH_MD = read(path.join(ROOT, 'ARCHITECTURE.md'));
const TOLERANCE = 0.10;

function within(actual, claimed, what) {
  const drift = Math.abs(actual - claimed) / actual;
  assert.ok(
    drift <= TOLERANCE,
    `${what}: the docs say ${claimed.toLocaleString()}, reality is ${actual.toLocaleString()} `
    + `(${(drift * 100).toFixed(0)}% off, tolerance ${TOLERANCE * 100}%). `
    + 'Update the document — do not widen the tolerance.'
  );
}

test('CLAUDE.md states server.js\'s real size', () => {
  const m = CLAUDE_MD.match(/Architecture of `app\/server\.js` \(~([\d,]+) lines/);
  assert.ok(m, 'CLAUDE.md no longer carries the "Architecture of app/server.js (~N lines" heading '
    + '— if the heading moved, re-point this test rather than deleting it.');
  const lines = read(path.join(APP, 'server.js')).split('\n').length;
  within(lines, Number(m[1].replace(/,/g, '')), 'server.js line count');
});

test('CLAUDE.md states the real test count', () => {
  const m = CLAUDE_MD.match(/([\d,]+) tests as of \d{4}-\d{2}-\d{2}/);
  assert.ok(m, 'CLAUDE.md no longer carries "N tests as of YYYY-MM-DD".');
  // Counted statically rather than by running the suite (a test cannot run its own
  // runner). A declaration at the start of a line is one test; on 2026-10-01 this
  // proxy read 3,388 against a real 3,399 — 0.3% low, well inside tolerance.
  const declared = fs.readdirSync(path.join(APP, 'test'))
    .filter((f) => f.endsWith('.test.js'))
    .reduce((n, f) => n + (read(path.join(APP, 'test', f)).match(/^\s*(?:await\s+)?(?:test|it)\(/gm) || []).length, 0);
  within(declared, Number(m[1].replace(/,/g, '')), 'test count');
});


// ── ARCHITECTURE.md's "Scale, measured" table (added 2026-10-02) ───────────
// The P1 test guarded CLAUDE.md's two figures and left ARCHITECTURE.md's whole
// scale table unasserted — and that table drifted inside ONE DAY. It was
// written on 2026-10-01 claiming 155 modules / 20,142 server lines / 3,405
// tests; by the next morning P2 had deleted five modules, P3 had added five
// under core/, and three sessions had grown server.js by 238 lines.
//
// That is the same defect ARCHITECTURE.md's own Gap 6 describes — a document
// stating measured facts with nothing checking them — reproduced in the
// document written to report it. A table headed "Scale, measured" has to be
// measurable or it should not claim to be measured.
//
// Counted the same way the doc states them, so the doc and the test cannot
// disagree about what is being counted:
//   modules  = app/*.js + app/core/*.js   (the doc spells out the split)
//   tests    = test declarations at line start, the same proxy the CLAUDE.md
//              test uses, because a test cannot run its own runner
const ARCH_FIGURES = [
  {
    what: 'ARCHITECTURE.md module count',
    re: /\| `app\/` modules \| \*\*([\d,]+)\*\* files/,
    actual: () => countFiles(APP).length + countFiles(path.join(APP, 'core')).length,
  },
  {
    what: 'ARCHITECTURE.md app/ total lines',
    re: /\| `app\/` modules \| \*\*[\d,]+\*\* files, \*\*([\d,]+)\*\* lines/,
    actual: () => linesIn(countFiles(APP)) + linesIn(countFiles(path.join(APP, 'core'))),
  },
  {
    what: "ARCHITECTURE.md server.js line count",
    re: /\| `app\/server\.js` \| \*\*([\d,]+)\*\* lines/,
    actual: () => read(path.join(APP, 'server.js')).split('\n').length,
  },
  {
    what: 'ARCHITECTURE.md renderer/ line count',
    re: /\| `app\/renderer\/` \| ([\d,]+) lines/,
    actual: () => linesIn(countFiles(path.join(APP, 'renderer'))),
  },
  {
    what: 'ARCHITECTURE.md test-file count',
    re: /\| Tests \| \*\*[\d,]+\*\* across ([\d,]+) files/,
    actual: () => fs.readdirSync(path.join(APP, 'test')).filter((f) => f.endsWith('.test.js')).length,
  },
  {
    // The figure BESIDE the file count. Asserting one and not the other is how
    // half a row goes stale while the test stays green — the first draft of this
    // block did exactly that.
    what: 'ARCHITECTURE.md test count',
    re: /\| Tests \| \*\*([\d,]+)\*\* across [\d,]+ files/,
    actual: () => fs.readdirSync(path.join(APP, 'test'))
      .filter((f) => f.endsWith('.test.js'))
      .reduce((n, f) => n + (read(path.join(APP, 'test', f)).match(/^\s*(?:await\s+)?(?:test|it)\(/gm) || []).length, 0),
  },
];

function countFiles(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names.filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f));
}
function linesIn(files) {
  return files.reduce((n, f) => n + read(f).split('\n').length, 0);
}

test('ARCHITECTURE.md\'s "Scale, measured" table is actually measured', () => {
  for (const f of ARCH_FIGURES) {
    const m = ARCH_MD.match(f.re);
    assert.ok(m, f.what + ': the row this test reads is gone from ARCHITECTURE.md. '
      + 'If the table was reshaped, re-point this test rather than deleting it — an '
      + 'unasserted scale table is how 2026-10-01\'s drifted in a day.');
    within(f.actual(), Number(m[1].replace(/,/g, '')), f.what);
  }
});

test('ARCHITECTURE.md does not describe a four-rung autonomy ladder', () => {
  // The modes collapsed to OFF <-> ASSIST on 2026-10-01. A document still
  // describing SHADOW or CONTROL as enterable would be describing authority the
  // app no longer has — and this is the document a cold session plans from.
  assert.doesNotMatch(ARCH_MD, /the four-rung CONTROL ladder/,
    'the ladder is gone; the toggle is OFF or ASSIST');
  assert.match(ARCH_MD, /Autonomy has one mode: ASSIST/,
    'and the document must say so positively, not merely omit the old claim');
});

// Every path the docs name in backticks must resolve. This is the assertion that
// would have caught both wrong module paths, and the one that matters most to a
// cold session: a path in CLAUDE.md is read as an instruction about where to look.
const DOC_FILES = ['CLAUDE.md', 'ARCHITECTURE.md', 'DOCS_INDEX.md', 'HANDOVER.md', 'AGENTS.md'];
// Paths that are deliberately absent. Each needs a reason, because an allowlist is
// how a real drift gets waved through.
const GONE_ON_PURPOSE = new Set([
  'align_notes.json',         // merged into DATA/mind_log.json on 2026-08-25 (read through mindLogLoad)
  'chat_transcript.json',     // bare-name form of DATA/chat_transcript.json, replaced by chat-archive.js
  'anthropic-native.js',      // documented as REMOVED in the 2026-09-02 consolidation
  'day-plan.js',              // removed 2026-11-20 (X37): the rulebook is the only rule source
  'DATA/lessons_log.json',    // legacy migration source; may not exist on a fresh install
  'DATA/chat_transcript.json',// the rolling 40-turn file chat-archive.js replaced
  'README_START_HERE.md',     // written into each retired duplicate, outside this repo
  'DATA/mind_log.json',       // runtime state, created on first write
  'lessons_log.json',         // the same legacy file, named bare in that paragraph
  'loop_state.json',          // runtime state, created on first write
  // Remote feed filenames, not local files: the server fetches these over HTTPS
  // from nfs.faireconomy.media.
  'ff_calendar_thisweek.json',
  'ff_calendar_nextweek.json',
  // ARCHITECTURE.md's Gap 3 writes this path out in order to say it is WRONG (the
  // module lives at app/renderer/). Flagging it would mean flagging the document
  // for correctly reporting a bug.
  'app/size-freeze-guard.js',
  'po3-filter.js',            // recorded in ARCHITECTURE.md as deleted
  // DELETED 2026-10-01 (P2/G2): built, tested, wired to nothing. ARCHITECTURE.md's
  // Gap 2 table names each one in order to record the decision and where to find it
  // again (git log --diff-filter=D). Flagging these would mean flagging the document
  // for keeping an accurate record of its own resolution.
  'markov-regime.js',
  'feature-separation.js',
  'condition-candidates.js',
  'agreement-filter.js',
  'unified-data.js',
  // ── Live-install-only / runtime-state files, absent from the V3 worktree ──
  'DATA/pattern_memory/episodes.jsonl', // runtime state, created on first write
  'sessions/Now.md',                    // runtime projection, rewritten-whole, not committed
  'DATA/coaches/advice.jsonl',          // runtime state, created on first write
  'roster.json',                        // runtime state, created on first run
  'HOW_MNQ_COPILOT_WORKS.md',           // doc present on live-feed-loop, not this worktree
  // docs/archive/* — archived planning docs on live-feed-loop, not this worktree
  'docs/archive/DSH_START_HERE.md',
  'docs/archive/DSH_PROJECT_HANDOFF.md',
  'docs/archive/DSH_F0_F4_ACCEPTANCE_FIXES.md',
  'docs/archive/DSH_INDIA_DESK_PLAN.md',
  'docs/archive/DSH_TRADE_FORENSICS_PLAN.md',
  'docs/archive/CLAUDE_HANDOFF_2026-09-04.md',
  'docs/archive/CLAUDE_HANDOFF_INDIA_DESK_2026-09-06.md',
  'docs/archive/CLAUDE_HANDOFF_QUESTIONNAIRE_2026-09-09.md',
  'docs/archive/CLAUDE_PROPOSAL_2026-09-04.md',
  'docs/archive/PART6_IMPLEMENTATION_RUNBOOK.md',
  'docs/archive/PART6_VERIFICATION_RESULT.md',
  'docs/archive/PART7_BRAIN_LOOP_DESIGN.md',
  'docs/archive/TRADINGVIEW_MCP_AUDIT.md',
  'docs/archive/bug-audit-report-2026-08-12.md',
  'docs/archive/2026-08-24.md',
]);

// Data files the running app creates in DATA/ (never in git). They resolve on the live install and are absent from
// every clean checkout, so a worktree failed this test for files that are exactly where the docs say (X10, 2026-11-18).
// Only the names HANDOVER.md's data-layout table lists; a module or doc path never belongs here.
const RUNTIME_STORES = new Set([
  'token-usage.jsonl', 'account_fees.json', 'account_journeys.json', 'balance_ledger.json', 'day_trades.json',
  'eval_milestones.json', 'maemfe.json', 'tv_broker_feed_state.json',
]);

// Two kinds of claim, checked two ways. A path WITH a directory in it ("DATA/x.json",
// "renderer/app.js") is a claim about where the file lives, so it must resolve exactly
// — that is the check that catches a module after it moves folders. A BARE filename
// ("app.js", "day_trades.json") is only a claim that the thing exists, since the prose
// routinely names a module without repeating its folder; those resolve by basename
// anywhere in the repo.
const basenames = new Set();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name.startsWith('_ARCHIVED')) continue;
    if (e.isDirectory()) walk(path.join(dir, e.name));
    else basenames.add(e.name);
  }
})(ROOT);

const SEARCH_ROOTS = [ROOT, APP, path.join(APP, 'test'), path.join(APP, 'renderer'),
  path.join(ROOT, 'DATA'), path.join(ROOT, 'sessions'), path.join(ROOT, 'tradingview-mcp')];

function resolves(rel) {
  if (!rel.includes('/')) return basenames.has(rel);
  return SEARCH_ROOTS.some((base) => fs.existsSync(path.join(base, rel)));
}

for (const docName of DOC_FILES) {
  test(`${docName} names only paths that exist`, () => {
    const doc = read(path.join(ROOT, docName));
    const claimed = new Set(
      (doc.match(/`[A-Za-z0-9_./-]+\.(?:js|json|md|bat|jsonl|py)`/g) || [])
        .map((s) => s.slice(1, -1))
        // A leading '-' is table shorthand for a shared prefix
        // ("`trade-confirm-rules.js` / `-dedup.js`"), not a path.
        .filter((p) => !GONE_ON_PURPOSE.has(p) && !p.includes('<') && !p.startsWith('-'))
    );
    const missing = [...claimed].filter((rel) => !resolves(rel) && !RUNTIME_STORES.has(rel));
    assert.deepStrictEqual(missing, [],
      `${docName} points at ${missing.length} path(s) that do not exist. Either the file moved `
      + '(fix the doc) or it was deleted on purpose (add it to GONE_ON_PURPOSE with the reason).');
  });
}

test('DOCS_INDEX.md accounts for every root document', () => {
  const index = read(path.join(ROOT, 'DOCS_INDEX.md'));
  const onDisk = fs.readdirSync(ROOT).filter((f) => f.endsWith('.md'));
  const unlisted = onDisk.filter((f) => !index.includes('`' + f + '`'));
  assert.deepStrictEqual(unlisted, [],
    `${unlisted.length} root .md file(s) are not classified in DOCS_INDEX.md. A new planning doc `
    + 'must declare whether it is CURRENT or HISTORICAL, or the next session cannot tell '
    + 'a live plan from a finished one — which is the whole reason that index exists.');
});

test('DOCS_INDEX.md lists nothing that has since been removed', () => {
  const index = read(path.join(ROOT, 'DOCS_INDEX.md'));
  const listed = [...new Set((index.match(/`[A-Za-z0-9_.-]+\.md`/g) || []).map((s) => s.slice(1, -1)))];
  const vanished = listed.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  assert.deepStrictEqual(vanished, [],
    'DOCS_INDEX.md lists documents that no longer exist. Remove the rows, or restore the files.');
});

// Carried over from the parallel P1 pass (commit e6542f9) so the assertion is not
// lost: an index with no review date is indistinguishable from a stale one, and
// the whole point of DOCS_INDEX.md is telling a cold session what is still true.
test('DOCS_INDEX.md names the date its statuses were last reviewed', () => {
  const index = read(path.join(ROOT, 'DOCS_INDEX.md'));
  assert.match(
    index, /last reviewed: \*\*\d{4}-\d{2}-\d{2}\*\*/,
    'DOCS_INDEX.md must state when its CURRENT/HISTORICAL calls were last checked.'
  );
});

// ── the PUBLIC page must match the code too (2026-10-05) ────────────────────
// WHY THIS BLOCK EXISTS. Every assertion above guards a document that only this
// repo reads. Nothing guarded landing/index.html — the one document STRANGERS
// read — and it drifted furthest of all.
//
// Found 2026-10-05, live on the public site: the page advertised a four-rung
// autonomy ladder (Shadow / Advise / Assist / Control) with an evidence gate
// holding the top rung shut. The four rungs were merged into ONE on 2026-10-01
// and the gate was retired the same day; 'shadow' now migrates to 'off'. The
// page also said "$200 risk per trade" (the real per-trade cap is $300; $200 is
// the DAILY loss ceiling), called Playbook D "Recording only" when its
// shadowOnly flag is false, and called C-ADX "the only one permitted to place"
// when two playbooks can.
//
// Four of those five errors understated what can send a real order. That is the
// worst direction for a live-money tool to be wrong in, in public. ARCHITECTURE.md
// was protected from the identical claim by an assertion written on 2026-10-01
// (see the four-rung test above) — the marketing page simply was not on the list.
//
// NOTE ON SCOPE. This guards the SOURCE at landing/index.html. The deployed copy
// lives in a separate public repo and is updated by a manual copy (landing/DEPLOY.md
// step 4), so a green test here means the source is honest, NOT that the live site
// has been republished. Re-deploy after any change this test protects.
const LANDING = read(path.join(ROOT, 'landing', 'index.html'));
const autonomy = require('../autonomy-modes.js');

test('the landing page does not resurrect the retired autonomy rungs', () => {
  // The retired mode names, taken from the migration map rather than retyped —
  // LEGACY_MODES is precisely the set of ids that no longer exist as modes.
  for (const dead of Object.keys(autonomy.LEGACY_MODES)) {
    const asRung = new RegExp('<h3>\\s*' + dead + '\\s*</h3>', 'i');
    assert.doesNotMatch(LANDING, asRung,
      `landing/index.html presents "${dead}" as an autonomy mode. It was retired on `
      + `2026-10-01 and migrates to "${autonomy.LEGACY_MODES[dead]}". The public page must not `
      + 'offer a mode the app cannot enter.');
  }
  // And it must say what IS true, positively — omitting the old claim is not enough.
  for (const live of autonomy.MODES) {
    const asRung = new RegExp('<h3>\\s*' + live + '\\s*</h3>', 'i');
    assert.match(LANDING, asRung,
      `landing/index.html never names the real mode "${live}". MODES is the whole truth `
      + 'about what this app can be switched to; the page must show each one.');
  }
  assert.doesNotMatch(LANDING, /Four rungs\./,
    'the four-rung ladder headline is back on the public page; there are two states.');
});

test('the landing page states the real autonomy risk caps', () => {
  const d = autonomy.MODE_DEFAULTS.assist;
  assert.match(LANDING, new RegExp('\\$' + d.perTradeRiskCapUsd + '\\s*<small>per-trade risk cap'),
    `landing/index.html must show the per-trade cap as $${d.perTradeRiskCapUsd}. It said $200 `
    + 'for eight months — which was not merely the wrong number but the wrong UNIT, since $200 '
    + 'is the daily loss ceiling.');
  assert.match(LANDING, new RegExp('\\$' + d.dailyLossCeilingUsd + ' daily loss ceiling'),
    `landing/index.html must show the daily loss ceiling as $${d.dailyLossCeilingUsd}.`);
});

test('the landing page does not understate which playbooks can place', () => {
  const rules = JSON.parse(read(path.join(APP, 'rules.json')));
  const reg = rules.playbookRegistry || {};
  const canPlace = Object.entries(reg)
    .filter(([k, v]) => !k.startsWith('_') && v && typeof v === 'object' && v.shadowOnly === false)
    .map(([k]) => k);

  if (canPlace.length > 1) {
    assert.doesNotMatch(LANDING, /the only one permitted to place/i,
      `${canPlace.length} playbooks have shadowOnly:false (${canPlace.join(', ')}), so no single `
      + 'one is "the only one permitted to place". Saying so understates what can send a real '
      + 'order, which is the one direction this page must never be wrong in.');
  }
  // A playbook that may place must not be described as recording-only anywhere.
  if (canPlace.length) {
    assert.doesNotMatch(LANDING, /<div class="meta">Recording only<\/div>/,
      'a playbook card still says "Recording only" while ' + canPlace.join(', ')
      + ' may place. Check every card against rules.json playbookRegistry.shadowOnly.');
  }
});

test("the landing page's measured stats are actually measured", () => {
  const stat = (re, what) => {
    const m = LANDING.match(re);
    assert.ok(m, `${what}: the stat this test reads is gone from landing/index.html. If the strip `
      + 'was reshaped, re-point this test rather than deleting it.');
    return Number(m[1].replace(/,/g, ''));
  };
  const serverModules = countFiles(APP).length + countFiles(path.join(APP, 'core')).length;
  within(serverModules, stat(/<dt class="num">([\d,]+)<\/dt><dd>server modules/, 'landing server modules'),
    'landing server-module count');

  const browserModules = countFiles(path.join(APP, 'renderer')).length;
  within(browserModules, stat(/server modules, plus ([\d,]+) in the browser/, 'landing browser modules'),
    'landing browser-module count');

  const testFiles = fs.readdirSync(path.join(APP, 'test')).filter((f) => f.endsWith('.test.js')).length;
  within(testFiles, stat(/<dt class="num">([\d,]+)<\/dt><dd>test files/, 'landing test files'),
    'landing test-file count');

  // Same proxy ARCHITECTURE.md's "WebSocket cases" figure uses. The page said 165
  // against a real ~123 — 32% out, far past rounding, so this one is asserted too.
  const cases = (read(path.join(APP, 'server.js')).match(/case '/g) || []).length;
  within(cases, stat(/<dt class="num">([\d,]+)<\/dt><dd>inbound message types/, 'landing message types'),
    'landing inbound-message-type count');
});

// ── rules.json's own prose must match its own switches (2026-10-02, J7) ──────
// G7 of JEV_GAP_PLAN.md. typesafe._status read "both BUILT and both switched OFF…
// The ONE remaining step is the key" while all three switches were true, the key
// worked, and 406 real calls had landed across 13 trading days. A future session
// reads a string like that and plans from it — which is the same class of harm as
// the stale canonical-path line CLAUDE.md carried until 2026-09-22.
//
// Asserted rather than remembered: this is prose describing machine-readable state
// sitting in the same file, so the drift is mechanically detectable and there is no
// excuse for catching it by hand three weeks later.
test('rules.json typesafe._status does not contradict its own switches', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(APP, 'rules.json'), 'utf8'));
  const t = rules.typesafe || {};
  const status = String(t._status || '');
  assert.ok(status.length > 40, 'typesafe._status must describe what is actually live');

  const on = [];
  if (t.enabled === true) on.push('typesafe.enabled');
  if (t.router && t.router.enabled === true) on.push('typesafe.router.enabled');
  if (t.battery && t.battery.enabled === true) on.push('typesafe.battery.enabled');

  if (!on.length) return;   // nothing is on; the prose cannot contradict it

  // ── READ ONLY THE CURRENT CLAIM ──────────────────────────────────────────
  // The status deliberately keeps a record of what it USED to say wrongly, because
  // that record is the useful part — it tells the next reader this field drifts. So
  // a naive scan for the stale phrases flags the correction itself. The convention
  // instead: everything after "LIVE AS OF <date>:" is the claim about now, and only
  // that segment is held to the switches. Anything before it is history.
  const marker = status.search(/LIVE AS OF\s+\d{4}-\d{2}-\d{2}\s*:/i);
  assert.ok(marker >= 0,
    'typesafe._status must carry a "LIVE AS OF <date>:" segment stating what is actually on. '
    + 'Without one there is no way to tell a current claim from a kept record of an old one, '
    + 'and this field drifted for three weeks exactly that way.');
  const live = status.slice(marker);

  for (const lie of [/both\s+switched\s+OFF/i, /\bare\s+BOTH\s+OFF\b/i, /\bis\s+OFF\b/i,
    /The ONE remaining step is the key/i]) {
    assert.ok(!lie.test(live),
      'the LIVE AS OF segment of typesafe._status says something is off while these are ON: '
      + on.join(', ') + '. Update the prose or the switches — a future session plans from '
      + 'this sentence, which is how it went stale for three weeks with 406 calls on disk.');
  }
});

test('ARCHITECTURE.md Gap 8 cannot claim the coaches are not graded (LOOP_CLOSURE_PLAN T8 drift guard)', () => {
  // Conditional on the wiring existing: this guard exists because server.js
  // requires the grader that grades the coaches, so the gap register must
  // never again describe them as ungraded. Crude by design — it would have
  // caught the 2026-09-24 text with the 2026-09-24 code.
  const srv = read(path.join(APP, 'server.js'));
  if (!srv.includes("require('./advice-grader')")) return;
  const i = ARCH_MD.indexOf('### Gap 8');
  assert.ok(i >= 0, 'ARCHITECTURE.md no longer has a "### Gap 8" heading — re-point this test rather than deleting it.');
  const end = ARCH_MD.indexOf('---', i);
  const gap = ARCH_MD.slice(i, end === -1 ? undefined : end);
  assert.ok(!gap.includes('not graded'),
    'Gap 8 still says the coaches are "not graded", but server.js requires the advice-grader that grades them. '
    + 'Update the document, not this assertion.');
});
