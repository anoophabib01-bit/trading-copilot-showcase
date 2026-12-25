// node --test test/market-facts-sweep.test.js          (UPDATE_SWEEP=1 rewrites the counts; only when lowering them)
// Forex desk F1: futures facts (point values, "contract(s)", MNQ/MGC, CME, commission per contract, the 18:00 day
// end) must come from app/market-profile.js, not be written at the call site. This sweep counts the code lines that
// still name one, per file, outside two groups that are allowed to: futures-only modules (switched off for forex in
// F2, never routed) and the persona/prompt text that F3 rewrites under the Prompt/LLM convention.
// It fails when any file's count goes UP (a new futures literal). Tasks 6-8 lower the counts towards 0.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.resolve(__dirname, '..');
const LIST = path.join(__dirname, 'market-facts-allowlist.json');
// A money name counts only when it is GIVEN a written number (`pointValue: 2`, `POINT_VALUE = { ... }`). Found
// 2026-11-16 (Task 7): most hits were the name `pointValue` carrying a value already read from rules.json or
// instruments.js through a parameter or field; renaming those changes nothing, the same trap as the size word.
const FACT = /\b(?:pointValue|POINT_VALUE|tickValue|commissionPerContract\w*)\s*[:=]\s*[\d{[]|\bMNQ\b|\bMGC\b|\bCME\b|'18:00'/;
// The size WORD counts only where a trader reads it: inside a string, after code names are removed (a variable
// `contracts`, the rules.contracts key, `contracts:` fields), regex literals (input parsing, F2's job) and the
// day-contract feature, whose name stays (F1 plan Task 6). Found 2026-11-16: counting every `contract` made the
// plan's "count at 0" unreachable without renaming code the plan says not to rename.
// Not market facts: the project folder's name and the app's auth header (found in Task 7).
const NOT_A_FACT = /MNQ-CoPilot|x-mnq-token/gi;
const SIZE_WORD = /\b[Cc]ontracts?\b/; // "Contracts-per-day cap is off." counts too
const NOT_A_SIZE_WORD = [
  /\/(?:\\\/|[^/\n])*\bcontracts?\b(?:\\\/|[^/\n])*\/[gimsuy]*/g,          // regex literals
  /(\.|\b(?:const|let|var)\s+)contracts?\b|\bcontracts?\s*(?=[:=[]|\((?!s\))|\.\w)|\[\s*['"]contracts?['"]\s*\]/g, // code names
  /['"]contracts?['"]\s*[,\]:)]/g,                                            // a quoted key or column name
  /contract to sign|contract not signed|contract-(get|sign)|pp-contract|dayContract|output contract|contractUnsigned/gi,
  /\[contract\]|type: 'contract'|[Tt]oday(\\'|')s contract|r\.contract\b/g,     // the day-contract feature's log and messages
  /rules\.json contracts|contract spec|['"][\w-]*-contracts['"]/g,          // the config key named in errors; ids
  /\$\{contracts\}|\+ contracts \+/g,                                         // a variable named contracts, interpolated
];
// F2 Task 2: the platform name a trader reads ("NinjaTrader" inside a string) comes from SW.platformName().
const PLATFORM = /\bNinjaTrader\b/;
// Counted anywhere outside a trailing comment, so plain JSX text (<span>... NinjaTrader ...</span>) counts too.
function namesPlatform(line) {
  return PLATFORM.test(line.replace(/\s\/\/\s[^\n]*$/, '')); // [^\n]: a CRLF line keeps its \r
}
function namesSizeWord(line) {
  if (line.includes('[contract]')) return false; // a day-contract log line, whatever else it says
  let s = line;
  for (const re of NOT_A_SIZE_WORD) s = s.replace(re, ' ');
  const m = SIZE_WORD.exec(s);
  return !!m && /['"`]/.test(s.slice(0, m.index));
}
const DIRS = ['.', 'core', 'renderer'];

// renderer/design/ is the V3 page the cloud desk serves at /live/ (found 2026-11-16: the plan named only the
// classic renderer/app.js). Its sources are scanned recursively; ds-bundle.js is generated from components/.
const DESIGN = 'renderer/design';
function files() {
  const out = [];
  for (const d of DIRS) {
    for (const f of fs.readdirSync(path.join(APP, d))) if (f.endsWith('.js')) out.push(path.posix.join(d === '.' ? '' : d, f));
  }
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(APP, rel), { withFileTypes: true })) {
      const r = rel + '/' + e.name;
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(r); }
      else if (/\.(js|jsx)$/.test(e.name) && r !== DESIGN + '/ds-bundle.js') out.push(r);
    }
  };
  walk(DESIGN);
  return out.sort();
}

// Line ranges [from, to] (0-based, inclusive) of the F3 prompt blocks in one file.
function f3Ranges(lines, names) {
  const ranges = [];
  for (const name of names) {
    const start = lines.findIndex((l) => new RegExp('^(const|let|var|function|async function) ' + name + '\\b').test(l));
    if (start < 0) continue;
    let end = start;
    if (/^(async )?function /.test(lines[start])) { while (end < lines.length - 1 && !/^}/.test(lines[end])) end++; }
    // A tool-schema array (the model reads tool descriptions as instructions) ends at the "];" in column 0.
    else if (/=\s*\[\s*$/.test(lines[start])) { while (end < lines.length - 1 && !/^\];/.test(lines[end])) end++; }
    // A prompt constant ends at the first line ending in "`;" (nested `${x ? `...` : ''}` templates never do).
    else { while (end < lines.length - 1 && !/`;\s*$/.test(lines[end])) end++; }
    ranges.push([start, end]);
  }
  return ranges;
}

function countFile(rel, list) {
  const lines = fs.readFileSync(path.join(APP, rel), 'utf8').split('\n');
  const ranges = f3Ranges(lines, list.laterParts.F3[rel] || []);
  let n = 0;
  lines.forEach((l, i) => {
    const t = l.trim();
    if (!t || t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
    if (ranges.some(([a, b]) => i >= a && i <= b)) return;
    // A record of past futures data ("verified at 2 contracts", "24 and 29 contracts cost you $879") is true only
    // as futures; rewording it per market would make it false. Tagged in the code so every exception is visible.
    if (l.includes('// futures-history')) return;
    // Futures-specific until F2 replaces it: "contract" meaning a futures contract (not a size), futures symbol
    // parsing, the rules.json copies. Tagged so F2's list is one grep and nothing is lost.
    if (l.includes('// F2:')) return;
    // An MNQ-only study (Playbook C ADX, Playbook D's bar archive, MAE/MFE on the 1m archive, the gold/silver brief):
    // the symbol IS the study, so a "default symbol" there would be false. F2 switches these off, as it does the
    // futuresOnlyModules; the tag is the line-level form of that list.
    if (/\/[/*] futures-only:/.test(l)) return; // also {/* futures-only: */} inside JSX
    // F2: a line that branches on the market itself carries the futures wording legitimately (market() === 'forex' ? ... : ...).
    if (/market\(\)\s*===?\s*'forex'/.test(l)) return;
    const c = l.replace(NOT_A_FACT, ' ');
    if (FACT.test(c) || namesSizeWord(l) || namesPlatform(c)) n++;
  });
  return n;
}

function measure(list) {
  const skip = new Set(list.futuresOnlyModules);
  const counts = {};
  for (const rel of files()) {
    if (skip.has(rel)) continue;
    if (list.laterParts.F3[rel] && list.laterParts.F3[rel].length === 0) continue; // whole file is F3
    const n = countFile(rel, list);
    if (n) counts[rel] = n;
  }
  return counts;
}

test('no file names more futures facts than the allowlist records', () => {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  const now = measure(list);
  if (process.env.UPDATE_SWEEP === '1') {
    list.remaining = now;
    fs.writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
  }
  const worse = Object.entries(now).filter(([f, n]) => n > (list.remaining[f] || 0)).map(([f, n]) => `${f}: ${n} (allowed ${list.remaining[f] || 0})`);
  const total = Object.values(now).reduce((a, b) => a + b, 0);
  console.log(`market facts still to route: ${total} lines in ${Object.keys(now).length} files`);
  assert.deepEqual(worse, [], 'new futures literal outside market-profile.js — read it from profile() instead:\n' + worse.join('\n'));
});

test('every allowlisted module exists (a rename must not silently widen the sweep)', () => {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  const all = new Set(files());
  const missing = [...list.futuresOnlyModules, ...Object.keys(list.laterParts.F3)].filter((f) => !all.has(f));
  assert.deepEqual(missing, []);
});
