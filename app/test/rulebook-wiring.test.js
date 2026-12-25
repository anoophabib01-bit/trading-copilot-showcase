// node --test test/rulebook-wiring.test.js
// One rulebook (2026-11-18): the server wiring of user-rulebook.js. Source pins, as fresh-desk-rules.test.js does,
// because server.js cannot be booted inside a test. The pure logic is covered by user-rulebook.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n'); // a worktree with autocrlf checks out CRLF
const between = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));

test('cloud desks resolve the rulebook last in getActiveRules', () => {
  const body = src.slice(src.indexOf('function getActiveRules('), src.indexOf('// ── Trade receipts'));
  assert.match(body, /userRulebook\.applyUnsetOff\(/);
  assert.ok(body.lastIndexOf('applyUnsetOff') > body.lastIndexOf('overlayPackOnRules'));
});

test('the server answers rulebook-save and rulebook-seen', () => {
  assert.match(src, /case 'rulebook-save':/);
  assert.match(src, /case 'rulebook-seen':/);
});

test('cloud boot cleans the old defaults once', () => {
  assert.match(src, /userRulebook\.cleanStart\(/);
});

test('the forex starter carries no size cap', () => {
  const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'desk', 'rules.starter.forex.json'), 'utf8'));
  assert.equal(r.sizeCap, undefined);
});

test('owner app: getActiveRules unchanged and loosening waits a day', () => {
  const body = src.slice(src.indexOf('function getActiveRules('), src.indexOf('// ── Trade receipts'));
  assert.match(body, /if \(CLOUD_DESK\)/); // every new step sits behind CLOUD_DESK
  assert.match(body, /stageRules\.enforceSizeCapCeiling\(stageRules\.applyStageRules\(/); // owner path kept verbatim
});

test('cloud desks start every style rule off', () => {
  const body = between('function styleDefaults(', 'function forexDayTiers(');
  assert.match(body, /if \(CLOUD_DESK\) return userRulebook\.CLOUD_STYLE_DEFAULTS;/);
  assert.ok(body.indexOf('CLOUD_DESK') < body.indexOf("'forex'"), 'the cloud branch comes before the forex branch');
});

test('the firm maximum still wins over a higher rulebook size on a cloud desk', () => {
  const body = src.slice(src.indexOf('function getActiveRules('), src.indexOf('// ── Trade receipts'));
  assert.match(body, /Math\.min\(/);
});

test('the owner app settles a rulebook loosening once its day comes', () => {
  const body = between('function loadRules(', 'function withResolvedSessionWindows(');
  assert.match(body, /!CLOUD_DESK/);
  assert.match(body, /userRulebook\.settleRulebookPending\(/);
});

test('the old style-rule messages go through saveRulebook on a cloud desk', () => {
  const set = between("case 'style-rule-set':", "case 'style-rules-reset':");
  const reset = between("case 'style-rules-reset':", "case 'trading-mode-get':");
  for (const body of [set, reset]) {
    assert.match(body, /if \(CLOUD_DESK\)/);
    assert.match(body, /rulebookSaveNow\(/);
  }
  assert.match(between('function rulebookSaveNow(', '\n}'), /userRulebook\.saveRulebook\(/);
});

test('a cloud save that loosens says so in chat, with the counts', () => {
  const body = between("case 'rulebook-save':", "case 'rulebook-seen':");
  assert.match(body, /type: 'rulebook-save-result'/);
  assert.match(body, /rulebookSavedBroadcast\(/);
  const after = between('function rulebookSavedBroadcast(', '\n}');
  assert.match(after, /if \(CLOUD_DESK && r\.loosened\.length\)/);
  assert.match(after, /type: 'radar-card'/);
  assert.match(after, /'Saved\. You have loosened a rule ' \+ r\.counts\.week \+ \(r\.counts\.week === 1 \? ' time' : ' times'\) \+ ' this week \(' \+ r\.counts\.today \+ ' today\)\.'/);
});

test('the rulebook the page reads carries the new fields', () => {
  const body = between('function buildRulebookNow(', '// 2026-11-03: tell the screen');
  for (const k of ['cloud', 'scalperSame', 'seenAt', 'sizeCap', 'giveback', 'counts', 'sizeUnit']) assert.ok(body.includes('out.' + k + ' = '), k);
});

test('the page can save the rulebook and mark it seen', () => {
  const live = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');
  assert.match(live, /saveRulebook: function/);
  assert.match(live, /markRulebookSeen: function/);
  assert.match(live, /type: 'rulebook-save'/);
  assert.match(live, /type: 'rulebook-seen'/);
});

// Task 3 fix round 1 (2026-11-18 review): a cloud save must not write DEFAULT_RULES (Anoop's dailyLossTiers among
// them) into the desk's rules.json, or connector-results.dayTiersFromWeb stops reading the web My rules day stop.
test('cloud rulebook saves start from the raw rules file, never from loadRules()', () => {
  const helper = between('function readRawRulesFile(', '\n}');
  assert.match(helper, /JSON\.parse\(fs\.readFileSync\(RULES_PATH, 'utf8'\)\)/);
  assert.match(helper, /return \{\}/); // missing or corrupt file: an empty base
  const save = between('function rulebookSaveNow(', '\n}');
  assert.match(save, /saveRulebook\(rulesSaveBase\(\)/); // rulesSaveBase = CLOUD_DESK ? readRawRulesFile() : loadRules()
  const seen = between("case 'rulebook-seen':", "case 'style-rule-set':");
  assert.match(seen, /markSeen\(rulesSaveBase\(\)/);
  // the routed style-rule-set / style-rules-reset reach the file only through rulebookSaveNow
  const set = between("case 'style-rule-set':", "const pack = cachedFirmPack(loadConfig().firmPackId);");
  const reset = between("case 'style-rules-reset':", 'const raw = loadRules();');
  for (const body of [set, reset]) {
    assert.match(body, /rulebookSaveNow\(/);
    assert.doesNotMatch(body, /loadRules\(\)/);
  }
});

test('the rulebook save and the active rules know the desk market (forex lots, forex size floor)', () => {
  assert.match(between('function rulebookSaveNow(', '\n}'), /market: marketProfile\.profile\(\)\.market/);
  const body = src.slice(src.indexOf('function getActiveRules('), src.indexOf('// ── Trade receipts'));
  assert.match(body, /applyUnsetOff\([^;]*firmMaxContracts: firmMax, market \}\)/);
});

// Task 3 follow-up (2026-11-18): EVERY rules.json writer on a cloud desk starts from the raw file. loadRules() adds
// DEFAULT_RULES (the owner's dailyLossTiers among them); one such save switches off the web My rules day stop.
test('no saveRules() site on the cloud path builds its object from loadRules()', () => {
  assert.match(between('function rulesSaveBase(', '\n}'), /return CLOUD_DESK \? readRawRulesFile\(\) : loadRules\(\);/);
  const boot = between('if (CLOUD_DESK) {\n  try {\n    const res = userRulebook.cleanStart(', '\n}');
  assert.match(boot, /cleanStart\(JSON\.parse\(fs\.readFileSync\(RULES_PATH, 'utf8'\)\)\)/, 'the boot clean start reads the raw file');
  const re = /saveRules\(([^;]*)\);/g;
  let m, sites = 0;
  while ((m = re.exec(src))) {
    if (src.slice(m.index - 9, m.index) === 'function ') continue; // the definition
    sites++;
    const arg = m[1];
    const where = 'saveRules(' + arg + ') at offset ' + m.index;
    assert.doesNotMatch(arg, /loadRules\(\)/, where);
    // Owner-only sites: the case already left through an `if (CLOUD_DESK) { ... break; }` branch above them.
    // The site's own block: back to the nearest `case '...'`, top-level function or top-level if, whichever is closer.
    const start = Math.max(src.lastIndexOf("case '", m.index), src.lastIndexOf('\nfunction ', m.index), src.lastIndexOf('\nif (', m.index));
    const caseBody = src.slice(start, m.index);
    if (/if \(CLOUD_DESK\) \{[\s\S]*?break;\n\s*\}/.test(caseBody)) continue;
    const name = (arg.match(/^([A-Za-z_$][\w$]*)/) || [])[1];
    if (!name) continue;
    const before = caseBody;
    const decl = before.match(new RegExp('(?:const|let|var) ' + name.replace('$', '\$') + ' = ([^;]*);', 'g'));
    if (!decl) continue;
    assert.doesNotMatch(decl[decl.length - 1], /= (?:Object\.assign\()?loadRules\(\)/, where + ': ' + decl[decl.length - 1]);
  }
  assert.ok(sites >= 9, 'found ' + sites + ' saveRules sites');
});

test('Jessi hears the loosening counts from the same rulebook the pop-up reads', () => {
  const body = src.slice(src.indexOf('function buildJessiContext('), src.indexOf('if (minimal) return parts.join'));
  assert.match(body, /looseningCounts\(/);
  assert.match(body, /loosenFeedLine\(/);
});
