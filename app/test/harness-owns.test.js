'use strict';
// Desk-harness step 3 (2026-11-24): retiring desk twins one owned group at a time. harnessOwns ships EMPTY; Anoop flips.
// A desk twin goes quiet only where harness lines flow (a cloud desk with /warnings) AND its group is owned; in the same
// build the harness's line for that group is shown (harness-lines.js shown()).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../harness-lines');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const server = read('server.js');
const ws = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js');

test('mechanism: silencing only where harness lines flow; the page learns it from the server', () => {
  assert.match(server, /function harnessLinesOn\(\) \{ return CLOUD_DESK && typeof mcpBridge\.harnessLines === 'function'; \}/);
  assert.match(server, /function harnessTwinSilent\(twin\) \{ return harnessLinesOn\(\) && harnessLines\.deskTwinSilent\(twin, harnessOwns\(\)\); \}/);
  assert.match(server, /send\(ws, \{ type: 'harness-lines-on', on: harnessLinesOn\(\) \}\);/);
  assert.match(ws, /function twinSilent\(twin\) \{\n    return !!window\.PP_HARNESS_LINES_ON && !!window\.PPHarnessLines && window\.PPHarnessLines\.deskTwinSilent\(twin, \(window\.PP_RULES \|\| \{\}\)\.harnessOwns\);/);
  assert.match(ws, /case 'harness-lines-on': window\.PP_HARNESS_LINES_ON = !!m\.on; break;/);
  assert.match(read('renderer', 'design', 'ui_kits', 'payoutpartner', 'Workspace live.html'), /<script src="\/harness-lines\.js"><\/script>/);
  assert.match(server, /'harness-lines\.js', \/\/ desk-harness step 3/, 'served to the page from the app root');
});

test('the page copy of harness-lines.js leaks no globals but PPHarnessLines', () => {
  const vm = require('vm');
  const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(read('harness-lines.js'), ctx);
  assert.deepStrictEqual(Object.keys(ctx).filter((k) => k !== 'window'), ['PPHarnessLines']);
  assert.equal(ctx.PPHarnessLines.deskTwinSilent('F1', ['wins']), true);
});

// Phase F (2026-11-26): the hand-over list grows one batch per commit. Each batch's own test is below; this one pins the
// shipped list and that every group is all-or-nothing: owned = its harness lines show and its desk twins are silent;
// not owned = its desk twins speak and its harness lines stay hidden (never twice).
const SHIPPED = ['trade_count', 'break', 'loss_streak', 'long_hold', 'giveback', 'ratchet', 'wins', 'rr', 'churn', 'size_up', 'size_cap',
  'trade_stop', 'no_stop', 'day_stop', 'day', 'revenge'];
test('shipped: the build owns the hand-over list (Phase F batch 3: every group); every group is all-or-nothing', () => {
  // The starter files stay empty and are no longer the switch: a saved rules.json already holds harnessOwns and the starter fill only adds missing keys.
  for (const f of ['rules.json', '../cloud/desk/rules.starter.json', '../cloud/desk/rules.starter.forex.json'])
    assert.deepStrictEqual(JSON.parse(read(f)).harnessOwns, [], f);
  assert.deepStrictEqual([...H.OWNED], SHIPPED);
  assert.ok(Object.isFrozen(H.OWNED));
  assert.match(server, /if \(CLOUD_DESK\) raw\.harnessOwns = require\('\.\/harness-lines'\)\.OWNED\.slice\(\);\n  return withResolvedSessionWindows\(raw\);/, 'a cloud desk reads the build list, whatever its saved rules.json says');
  assert.equal(H.shown('session_count', []), true, 'trades per session has no desk twin: shown from day one');
  for (const [g, v] of Object.entries(H.GROUPS)) {
    const owned = H.OWNED.includes(g);
    for (const c of v.codes) assert.equal(H.shown(c, H.OWNED), owned, g + ': ' + c + (owned ? ' shows' : ' still hidden, the desk speaks'));
    for (const t of v.twins) assert.equal(H.deskTwinSilent(t, H.OWNED), owned, g + ': twin ' + t + (owned ? ' silent' : ' still speaks'));
  }
});

test('batch 1 (break, loss_streak, long_hold, giveback, ratchet): the F2 two-losses card goes quiet; the rest had no v3 alarm', () => {
  assert.equal(H.deskTwinSilent('F2:consecutive-losses', H.OWNED), true, 'the harness says "N losses in a row"');
  const upToBatch1 = ['trade_count', 'break', 'loss_streak', 'long_hold', 'giveback', 'ratchet'];
  assert.deepStrictEqual(SHIPPED.slice(0, upToBatch1.length), upToBatch1, 'batch 1 is a prefix of the shipped list');
  assert.equal(H.deskTwinSilent('F2:rapid-reentry', upToBatch1), false, 'the re-entry card is revenge\'s (batch 3), not batch 1\'s');
  assert.deepStrictEqual(['break', 'held_stop', 'loss_streak', 'long_hold', 'giveback', 'ratchet'].map((c) => H.shown(c, H.OWNED)), [true, true, true, true, true, true]);
  // The v3 break countdown (status line, rail, Today row) is a record of state, not an alarm, and stays.
  const tabs = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-tabs5.jsx');
  assert.match(tabs, /line:'On a break: '\+ppMmss\(brk\)\+' before your next entry\.'/);
});

test('batch 2 (wins, rr, churn, size_up, size_cap): the F1 / F3 / F4 cards and the size alert + size row go quiet', () => {
  for (const t of ['F1', 'F3', 'F4', 'card:size']) assert.equal(H.deskTwinSilent(t, H.OWNED), true, t);
  assert.deepStrictEqual(['wins_cap', 'wins_reached', 'rr', 'churn', 'size_up', 'turning_point', 'size_cap'].map((c) => H.shown(c, H.OWNED)), [true, true, true, true, true, true, true]);
  // What stays: the size guard telling the trader it is blind or stuck is guard health, not a twin (said once per spell).
  assert.match(ws, /if \(ev\.mode === 'blind'\) \{ tone = 'notice'; txt = once\.first\('blind-size'\)/);
  // The F5 card (trading more or bigger since a payout) is no harness group and keeps speaking.
  assert.ok(!Object.values(H.GROUPS).some((v) => v.twins.includes('F5')));
});

test('batch 3 (trade_stop, no_stop, day_stop, day, revenge): every group is owned; what goes quiet and what stays', () => {
  assert.deepStrictEqual([...H.OWNED].sort(), Object.keys(H.GROUPS).sort(), 'every group handed over');
  for (const t of ['card:pts', 'card:stop', 'day-stop-banner', 'closed:payout', 'F2:rapid-reentry']) assert.equal(H.deskTwinSilent(t, H.OWNED), true, t);
  assert.deepStrictEqual(['trade_stop', 'no_stop', 'stop_removed', 'stop_widened', 'day_stop', 'room', 'day', 'payout', 'revenge', 'held_break', 'receipt'].map((c) => H.shown(c, H.OWNED)),
    new Array(11).fill(true));
  // What stays: the per-trade stop's BLIND note, the adds row, and the full-screen day-stop screen (raised by the
  // harness's day_stop line itself, whatever harnessOwns says).
  assert.match(ws, /if \(m\.level === 'blind'\) \{ if \(once\.first\('blind-stop'\)\)/);
  assert.match(ws, /et === 'adds-to-position' \? ruleEvent/);
  assert.doesNotMatch(server.slice(server.indexOf('function dayStopFromLines'), server.indexOf('function harnessOwns()')), /harnessTwinSilent|harnessOwns/);
  // The desk's own closed-trade line drops its payout part (the harness's payout line says it) and keeps the rest.
  assert.match(ws, /\(t\.pnlUnknown \|\| twinSilent\('closed:payout'\) \/\* day owned: the harness's payout line says it \*\/ \|\| !window\.ppDaysText/);
});

test('flip revenge: the F2 rapid-reentry card goes quiet; flip loss_streak: the F2 consecutive-losses card does', () => {
  assert.match(server, /if \(!harnessTwinSilent\('F2:' \+ f2\.kind\)\) broadcast\(\{ type: 'mistake-pattern', pattern: 'F2'/);
  assert.equal(H.deskTwinSilent('F2:rapid-reentry', ['revenge']), true);
  assert.equal(H.deskTwinSilent('F2:consecutive-losses', ['revenge']), false, 'revenge does not silence the streak card');
  assert.equal(H.deskTwinSilent('F2:consecutive-losses', ['loss_streak']), true);
  assert.deepStrictEqual(['revenge', 'held_break', 'receipt'].map((c) => H.shown(c, ['revenge'])), [true, true, true]);
  assert.equal(H.shown('loss_streak', ['loss_streak']), true);
});

test('flip wins: the F1 card goes quiet, the harness wins_cap / wins_reached lines show', () => {
  assert.match(server, /if \(!harnessTwinSilent\('F1'\)\) broadcast\(\{ type: 'mistake-pattern', pattern: 'F1'/);
  assert.equal(H.deskTwinSilent('F1', ['wins']), true);
  assert.deepStrictEqual(['wins_cap', 'wins_reached'].map((c) => H.shown(c, ['wins'])), [true, true]);
});

test('flip rr: the F3 card goes quiet, the harness rr line shows', () => {
  assert.match(server, /if \(!harnessTwinSilent\('F3'\)\) broadcast\(\{ type: 'mistake-pattern', pattern: 'F3'/);
  assert.equal(H.deskTwinSilent('F3', ['rr']), true);
  assert.equal(H.shown('rr', ['rr']), true);
});

test('flip churn: the F4 card goes quiet, the harness churn line shows', () => {
  assert.match(server, /if \(!harnessTwinSilent\('F4'\)\) broadcast\(\{ \/\/ step 3 flip: churn\n\s+type: 'mistake-pattern', pattern: 'F4'/);
  assert.equal(H.deskTwinSilent('F4', ['churn']), true);
  assert.equal(H.shown('churn', ['churn']), true);
});

test('flip no_stop: the trade card stop row and the no-stop alert go quiet; no_stop / stop_removed / stop_widened show', () => {
  assert.match(ws, /!curTrade\.rules\.stop && !twinSilent\('card:stop'\)\) curTrade\.rules/);
  assert.match(ws, /if \(et === 'no-stop' && twinSilent\('card:stop'\)\) break;/);
  assert.equal(H.deskTwinSilent('card:stop', ['no_stop']), true);
  assert.deepStrictEqual(['no_stop', 'stop_removed', 'stop_widened'].map((c) => H.shown(c, ['no_stop'])), [true, true, true]);
  assert.match(ws, /et === 'adds-to-position' \? ruleEvent/, 'the adds row (a working order that would add) is not a twin and stays');
});

test('flip trade_stop: the per-trade stop alert and row go quiet (not the BLIND warning); trade_stop shows', () => {
  assert.match(ws, /else if \(twinSilent\('card:pts'\)\) \{ \/\* step 3 flip trade_stop/);
  assert.match(ws, /if \(m\.level === 'blind'\) \{ if \(once\.first\('blind-stop'\)\) alertUser\('⚠ Per-trade stop can’t read/, 'the guard telling you it is blind is not a twin (said once per blind spell, 2026-11-24)');
  assert.equal(H.deskTwinSilent('card:pts', ['trade_stop']), true);
  assert.equal(H.shown('trade_stop', ['trade_stop']), true);
});

test('flip size_cap: the size alert and the trade card size row go quiet (not BLIND / STUCK); size_cap shows', () => {
  assert.match(ws, /else if \(ev\.mode === 'alarm-only' && twinSilent\('card:size'\)\) \{ txt = null;/);
  assert.match(ws, /if \(txt\) alertUser\('⚠ ' \+ txt, tone, 'oversize', !!row\);/);
  assert.match(ws, /\(!sz \|\| sz\.resolvedAt != null\) && !twinSilent\('card:size'\)\) curTrade\.rules/);
  assert.match(ws, /if \(ev\.mode === 'blind'\) \{ tone = 'notice'; txt = once\.first\('blind-size'\) \? 'Size guard can’t see your positions/, 'guard health stays (amber, once per blind spell, 2026-11-24)');
  assert.equal(H.deskTwinSilent('card:size', ['size_cap']), true);
  assert.equal(H.shown('size_cap', ['size_cap']), true);
});

test('flip day_stop: the older v3 day-stop notice goes quiet; day_stop / room show; the full-screen screen is never a twin', () => {
  const real = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-real.jsx');
  assert.match(real, /if\(window\.PPTwinSilent&&window\.PPTwinSilent\('day-stop-banner'\)\)return null;/);
  assert.equal(H.deskTwinSilent('day-stop-banner', ['day_stop']), true);
  assert.deepStrictEqual(['day_stop', 'room'].map((c) => H.shown(c, ['day_stop'])), [true, true]);
  assert.doesNotMatch(server.slice(server.indexOf('function dayStopFromLines'), server.indexOf('function harnessOwns()')), /harnessTwinSilent|harnessOwns/, 'the screen rises whatever harnessOwns says');
});
