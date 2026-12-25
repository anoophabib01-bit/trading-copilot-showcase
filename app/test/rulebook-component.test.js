// node --test test/rulebook-component.test.js
// One rulebook, Task 5: the first-visit pop-up, the top-bar button and the Setup tab block are ONE component
// (PPRulebookLive in v3-rulebook.jsx) over one save message. Source pins, plus the page's own Babel compiling the
// changed JSX and the payload builder run for real (an empty box must clear a rule, never save 0).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = path.join(__dirname, '..');
const UI = path.join(APP, 'renderer', 'design', 'ui_kits', 'payoutpartner');
const rb = fs.readFileSync(path.join(UI, 'v3-rulebook.jsx'), 'utf8');
const ws = fs.readFileSync(path.join(UI, 'Workspace live.html'), 'utf8');
const shell = fs.readFileSync(path.join(UI, 'v2-shell.jsx'), 'utf8');

test('one component: the pop-up and the Setup tab are PPRulebookLive', () => {
  assert.match(ws, /<PPRulebookLive[^>]*asPopup/); assert.equal((rb.match(/function PPRulebook/g) || []).length, 1);
});
test('scalper column only when the trader asks for it', () => { assert.match(rb, /Different numbers when scalping/); });
test('the rulebook saves in one call and says not set', () => {
  assert.match(rb, /PPLiveAct\.saveRulebook\(/); assert.match(rb, /not set/); assert.doesNotMatch(rb, /setStyleRule\(/);
});
test('first visit opens the rulebook before the tour', () => {
  assert.match(ws, /seenAt/); assert.match(ws, /markRulebookSeen\(/);
  // the tour's auto-open waits for the pop-up decision (rbPop false = closed or never needed)
  assert.match(ws, /rbPop!==false\|\|guideAsked\.current\)return;[^\n]*pp\.tourSeen/);
});
// 2026-11-19 guide once per user: live, the desk answers (its own flag + the cloud), not the browser alone.
test('the tour opens by itself only when the desk says this user has never seen it', () => {
  assert.match(ws, /getGuideSeen\(\)\.then\(seen=>\{if\(!seen\)open\(\);\}\)/);
  assert.match(ws, /if\(local\)\{window\.PPLiveAct\.markGuideSeen\(\);return;\}/, 'a browser that saw it before tells the desk instead of re-showing');
  const live = fs.readFileSync(path.join(__dirname, '../renderer/design/ui_kits/payoutpartner/live-ws.js'), 'utf8');
  assert.match(live, /getGuideSeen: function[^\n]*'guide-get'/);
  assert.match(live, /markGuideSeen: function[^\n]*'guide-seen'/);
  const srv = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  assert.match(srv, /case 'guide-get':[\s\S]{0,400}cfg\.guideSeenAt[\s\S]{0,1200}mcpBridge\.guideSeen\(false\)/);
  assert.match(srv, /case 'guide-seen':[\s\S]{0,300}mcpBridge\.guideSeen\(true\)/);
});

// 2026-11-19, found live on the forex desk: Anoop saved his Rulebook and the screen went dark — the guided tour
// had opened by itself and drawn its 55%-black spotlight. Cause: `seen: !!cloud` read "the server cannot tell me"
// (undefined: desk_guide_seen is not deployed yet) the same as "this user has never seen it". Every existing
// trader on today's production would have met the tour again. Unknown must never open it.
test('a cloud desk whose server cannot answer does NOT re-open the tour', () => {
  const srv = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const block = srv.slice(srv.indexOf("case 'guide-get'"), srv.indexOf("case 'guide-seen'"));
  // The unknown case must be decided BEFORE the plain !!cloud answer, which otherwise reads it as "never seen".
  assert.ok(block.indexOf('cloud === undefined') > 0, 'unknown is handled on its own');
  assert.ok(block.indexOf('cloud === undefined') < block.indexOf('seen: !!cloud'), 'unknown is answered first');
  assert.match(block, /CLOUD_DESK && cloud === undefined[\s\S]{0,160}unknown: true/, 'only a cloud desk defers to the server; the owner app has no cloud');
  const live = fs.readFileSync(path.join(__dirname, '../renderer/design/ui_kits/payoutpartner/live-ws.js'), 'utf8');
  assert.match(live, /getGuideSeen[^\n]*m\.unknown \? true :/, 'the page treats unknown as seen, so it stays shut');
});
// 2026-11-19: "? Tour" lost its own button (it is in the three dots now), so Rulebook sat beside ⋯ More.
// 2026-11-25 compact desk (Anoop approved): the Rulebook button left the top bar; it is in ⋯ More at every width.
// 30 Nov 2026 (Anoop): "the rulebook is hiding in more, get it out and place it between Guards and Account".
test('the Rulebook is a top-bar button between Guards and the account, and no longer in ⋯ More', () => {
  assert.match(shell, /onRulebook/);
  assert.equal((shell.match(/label:'Rulebook',onClick:onRulebook/g) || []).length, 0, 'not in either ⋯ menu');
  const g = shell.indexOf('data-tour="guards"'), r = shell.indexOf('data-tour="rulebook"'), a = shell.indexOf('data-tour="account"');
  assert.ok(g > 0 && g < r && r < a, 'Guards, then Rulebook, then the account');
  assert.equal((shell.match(/<VMenu caret label=/g) || []).length, 2, 'the bell and Guards show they open (caret)');
  assert.match(ws, /onRulebook=\{LIVE\?/);
});
test('rows use the rulebook labels', () => {
  for (const l of ['Max size per trade', 'Give back from peak', 'Trades per session', 'Trades per day', 'Day stop', 'Per-trade stop',
    'Break after a trade', 'only after a loss', 'Max time in a trade', 'Stop after losses in a row']) assert.ok(rb.includes(l), l);
});

// ── The page's Babel compiles the changed JSX ──
const babelCtx = (() => { const c = { console }; c.window = c; c.self = c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(APP, 'renderer', 'design', 'vendor', 'babel.min.js'), 'utf8'), c); return c; })();
const compile = (src) => babelCtx.Babel.transform(src, { presets: ['react'] }).code;
test('v3-rulebook.jsx, v2-shell.jsx and the page script compile', () => {
  compile(rb); compile(shell);
  const inline = ws.match(/<script type="text\/babel">([\s\S]*?)<\/script>/);
  assert.ok(inline, 'inline babel script'); compile(inline[1]);
});

// ── The payload builder, run for real ──
function loadPayload() {
  const c = { console, React: { useState: () => [], useEffect: () => {}, useRef: () => ({}) } };
  c.window = c; vm.createContext(c); vm.runInContext(compile(rb), c);
  assert.equal(typeof c.rbPayload, 'function', 'rbPayload is defined');
  return c.rbPayload;
}
const fld = (field, value, extra) => Object.assign({ field, value, pending: null, unit: field === 'breakAfterLossOnly' ? 'bool' : 'trades' }, extra);
const styleOf = (vals) => ({ today: { trades: 0, sessionTrades: 0, pnl: 0 }, fields: Object.entries(vals).map(([k, v]) => fld(k, v)) });
const cloudRb = () => ({ cloud: true, scalperSame: true, sizeUnit: 'lots', sizeCap: { value: 2, pending: null }, giveback: { value: null, pending: null },
  styles: { standard: styleOf({ tradesPerDay: 4, dayStopUsd: null, breakAfterLossOnly: false, lossesInARow: 0 }),
    scalper: styleOf({ tradesPerDay: 4, dayStopUsd: null, breakAfterLossOnly: false, lossesInARow: 0 }) } });

test('payload: only changed fields; an empty box is null, never 0', () => {
  const pay = loadPayload();
  const p = JSON.parse(JSON.stringify(pay(cloudRb(), { sizeCap: '', standard: { tradesPerDay: '4', dayStopUsd: '300' }, scalper: {} })));
  assert.deepEqual(p, { sizeCap: null, standard: { dayStopUsd: 300 } });
  const q = pay(cloudRb(), { standard: { tradesPerDay: '' }, scalper: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(q)), { standard: { tradesPerDay: null } });
});
test('payload: forex size keeps its decimals; junk is refused before sending', () => {
  const pay = loadPayload();
  assert.equal(pay(cloudRb(), { sizeCap: '0.05', standard: {}, scalper: {} }).sizeCap, 0.05);
  assert.throws(() => pay(cloudRb(), { standard: { tradesPerDay: 'abc' }, scalper: {} }), /Trades per day/);
});
test('payload: give-back needs both boxes or neither', () => {
  const pay = loadPayload();
  assert.deepEqual(JSON.parse(JSON.stringify(pay(cloudRb(), { arm: '400', retrace: '50', standard: {}, scalper: {} }))), { giveback: { armAtProfit: 400, retracePct: 50 } });
  assert.throws(() => pay(cloudRb(), { arm: '400', standard: {}, scalper: {} }), /Give back from peak/);
});
test('payload: scalper edits are dropped while scalping uses the same numbers; ticking copies what is shown', () => {
  const pay = loadPayload();
  assert.deepEqual(JSON.parse(JSON.stringify(pay(cloudRb(), { standard: {}, scalper: { tradesPerDay: '9' } }))), {});
  const p = JSON.parse(JSON.stringify(pay(cloudRb(), { scalperSame: false, standard: {}, scalper: { dayStopUsd: '200' } })));
  assert.equal(p.scalperSame, false);
  assert.deepEqual(p.scalper, { tradesPerDay: 4, dayStopUsd: 200, breakAfterLossOnly: false, lossesInARow: null });
});
test('payload: lossesInARow 0 and an empty box are the same "off" on a cloud desk', () => {
  const pay = loadPayload();
  assert.deepEqual(JSON.parse(JSON.stringify(pay(cloudRb(), { standard: { lossesInARow: '' }, scalper: {} }))), {});
});
