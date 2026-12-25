'use strict';
// One alert at a time (2026-11-24): the desk shows the most serious current problem in one line, guards that only
// cannot see are told on the Guards button, and a repeated condition is one alert. Red is a broken rule or a real
// loss of protection; waiting for the platform is grey; something to check is amber.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AP = require('../renderer/design/ui_kits/payoutpartner/alert-priority.js');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const P = 'NinjaTrader 8';
const G = (state, extra) => Object.assign({ id: 'size', name: 'Size guard', state }, extra || {});
const three = (state, extra) => ['Size guard', 'Per-trade stop', 'Protection'].map((name, i) => Object.assign({ id: 'g' + i, name, state }, extra || {}));
const ctx = (o) => Object.assign({ server: 'up', feed: 'ok', everConnected: true, guards: three('armed'), inTrade: false, breached: false, nt8Problem: null, positionsUnreadable: false, platform: P }, o);

test('all well: no alert line, a green Guards button', () => {
  assert.equal(AP.pickAlert(ctx()), null);
  assert.deepEqual(AP.guardsSummary(ctx()), { tone: 'green', reason: null });
  assert.equal(AP.feedTone(ctx()), 'green');
});

test('the founder\'s screenshot: platform not connected yet is grey and one line, never red', () => {
  // a fresh page: guards start blind "waiting for the server…", the platform reports not connected
  const c = ctx({ feed: 'dead', everConnected: false, guards: three('blind', { detail: 'waiting for the server…' }) });
  const a = AP.pickAlert(c);
  assert.equal(a.tone, 'grey');
  assert.equal(a.text, 'Waiting for NinjaTrader 8 to connect. Prices and positions show once it does.');
  assert.equal(AP.guardsSummary(c).tone, 'grey');
  for (const g of c.guards) assert.equal(AP.guardTone(g, c), 'grey', g.name);
  assert.equal(AP.feedTone(c), 'grey');
  assert.equal(AP.guardHint(c.guards[0], c), 'Waiting for NinjaTrader 8');
});

test('a guard that cannot see the account while flat is amber, on the Guards button, with no bar of its own', () => {
  const c = ctx({ guards: [G('blind', { label: 'BLIND', detail: 'BLIND · position read failing' }), G('armed'), G('armed')] });
  assert.equal(AP.pickAlert(c), null, 'folded into the Guards button');
  const s = AP.guardsSummary(c);
  assert.equal(s.tone, 'amber');
  assert.match(s.reason, /can’t see your positions in NinjaTrader 8/);
  assert.equal(AP.guardHint(c.guards[0], c), 'Can’t see your positions');
});

test('the same blind guard with a trade open is red: a real loss of protection', () => {
  const c = ctx({ inTrade: true, guards: [G('blind'), G('armed'), G('armed')] });
  assert.equal(AP.guardTone(c.guards[0], c), 'red');
  assert.equal(AP.pickAlert(c).id, 'trade-unseen');
  assert.equal(AP.pickAlert(c).tone, 'red');
  assert.equal(AP.guardsSummary(c).tone, 'red');
});

test('a guard that tried to act and failed is red, named, with one action', () => {
  const c = ctx({ guards: [G('failed', { detail: 'NOT PROTECTING · could not close the position' }), G('armed')] });
  const a = AP.pickAlert(c);
  assert.equal(a.tone, 'red');
  assert.equal(a.text, 'Not protecting you: Size guard. Watch your own size and stop in NinjaTrader 8.');
  assert.deepEqual(a.action, { label: 'Check again', kind: 'repair' });
  assert.equal(AP.guardHint(c.guards[0], c), 'Not protecting · could not close the position');
});

test('priority: breached beats everything, then a failed guard, then an unseen trade', () => {
  const worst = ctx({ breached: true, inTrade: true, server: 'down', feed: 'dead', positionsUnreadable: true, guards: [G('failed'), G('blind')] });
  assert.equal(AP.pickAlert(worst).id, 'breached');
  assert.equal(AP.pickAlert(worst).action.kind, 'account');
  assert.equal(AP.pickAlert(Object.assign({}, worst, { breached: false })).id, 'guard-failed');
  assert.equal(AP.pickAlert(Object.assign({}, worst, { breached: false, guards: [G('blind')] })).id, 'trade-unseen');
});

test('flat problems are amber and come one at a time: server, positions, feed, platform', () => {
  assert.equal(AP.pickAlert(ctx({ server: 'down', feed: 'dead', positionsUnreadable: true })).id, 'server-down');
  assert.equal(AP.pickAlert(ctx({ server: 'down' })).tone, 'amber');
  const pu = AP.pickAlert(ctx({ positionsUnreadable: true, feed: 'dead' }));
  assert.equal(pu.id, 'positions-unreadable');
  assert.equal(pu.tone, 'amber');
  assert.match(pu.text, /not assuming you are flat/);
  const fl = AP.pickAlert(ctx({ feed: 'dead' }));
  assert.equal(fl.id, 'feed-lost');
  assert.equal(fl.tone, 'amber', 'connected earlier, now quiet: something to check, not red');
  assert.equal(AP.feedTone(ctx({ feed: 'dead' })), 'amber');
  const pp = AP.pickAlert(ctx({ nt8Problem: 'The PayoutPartner add-on is not running in NinjaTrader 8.' }));
  assert.equal(pp.id, 'platform-problem');
  assert.deepEqual(pp.action, { label: 'Show the steps', kind: 'chat' });
});

test('a platform problem before the first connection is waiting (grey), with its own words', () => {
  const a = AP.pickAlert(ctx({ feed: 'dead', everConnected: false, nt8Problem: 'The add-on is not running.' }));
  assert.equal(a.tone, 'grey');
  assert.equal(a.text, 'The add-on is not running.');
});

test('while the page is still opening, nothing is said', () => {
  assert.equal(AP.pickAlert(ctx({ server: 'connecting', feed: 'unknown', everConnected: false })), null);
});

test('a watching guard reads in plain words in the menu', () => {
  assert.equal(AP.guardHint(G('armed', { label: 'ARMED', detail: 'ARMED · cap 4' }), ctx()), 'On · cap 4');
  assert.equal(AP.guardHint(G('armed', { label: 'WATCHING', detail: 'WATCHING · alerts you above 4' }), ctx()), 'Watching · alerts you above 4');
  assert.equal(AP.guardHint(G('armed', { label: 'ARMED', detail: 'ARMED' }), ctx()), 'On');
});

test('a guard switched off because its rule is not set never colours the button', () => {
  const c = ctx({ guards: [G('off', { detail: 'OFF · rule not set' }), G('armed')] });
  assert.equal(AP.guardsSummary(c).tone, 'green');
  assert.equal(AP.guardTone(c.guards[0], c), 'grey');
  assert.equal(AP.guardHint(c.guards[0], c), 'Off · rule not set');
});

test('nothing in the alert words says "signal", and nothing claims to block an order', () => {
  const cases = [ctx({ breached: true }), ctx({ guards: [G('failed')] }), ctx({ inTrade: true, feed: 'dead' }), ctx({ server: 'down' }),
    ctx({ positionsUnreadable: true }), ctx({ feed: 'dead' }), ctx({ feed: 'dead', everConnected: false })];
  for (const c of cases) {
    const a = AP.pickAlert(c);
    assert.ok(a && a.text);
    assert.doesNotMatch(a.text, /signal|block|blocked|DO NOT/i, a.id);
  }
});

test('once per condition: repeats are swallowed until the condition clears', () => {
  const g = AP.createOnceGate();
  assert.equal(g.first('positions-unreadable'), true);
  assert.equal(g.first('positions-unreadable'), false, 'the next poll');
  assert.equal(g.first('positions-unreadable'), false, 'a reconnect');
  assert.equal(g.first('feed-degraded'), true, 'another condition is its own alert');
  g.clear('positions-unreadable');
  assert.equal(g.active('positions-unreadable'), false);
  assert.equal(g.first('positions-unreadable'), true, 'it came back after clearing, so it is said again');
});

// Wiring, from the source text.
test('the page loads the module and shows one alert line instead of the old bars', () => {
  const html = read('Workspace live.html');
  assert.match(html, /<script src="alert-priority\.js"><\/script>/);
  assert.match(html, /<V2Alarms ctx=\{alertCtx\}/);
  assert.doesNotMatch(html, /PAYOUTPARTNER SERVER NOT RESPONDING/, 'folded into the one line');
  assert.doesNotMatch(html, /⚠ \{pr\}<\/div>/, 'the red platform-problem bar is folded in too');
  assert.doesNotMatch(html, /Account breached · read-only · use ⇄ Account/, 'and the breached bar');
  assert.match(html, /<PPDayStopOverlay\/>/, 'the full-screen day stop stays exactly as it is');
  const shell = read('v2-shell.jsx');
  assert.doesNotMatch(shell, /Live feed health:/, 'no separate feed-health bar');
  assert.match(shell, /PPAlertPriority\.pickAlert\(/);
  assert.match(shell, /const AP=window\.PPAlertPriority/);
  assert.match(shell, /AP\.guardsSummary\(actx\)/, 'the Guards button carries the feed-health reason');
});

test('live-ws says a repeated condition once: positions unreadable, platform problem, feed degraded, blind guards', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /var once = window\.PPAlertPriority \? window\.PPAlertPriority\.createOnceGate\(\)/);
  assert.match(ws, /case 'positions-unreadable':[^\n]*once\.first\('positions-unreadable'\)/);
  assert.doesNotMatch(ws, /__ppDegradedWarned/, 'the page-wide flag became a condition that clears');
  assert.match(ws, /once\.clear\('positions-unreadable'\)/);
  assert.match(ws, /once\.clear\('blind-' \+ id\)/, 'a guard seeing again lets its blind alert say so next time');
});

// ── An account card never shows a colour it cannot stand behind (2026-11-26) ─────────────────────────────────────
// Anoop, reading his desk during a reconnect: "Not connected to the payout partner server issue but the red panels
// have not appeared". The banner was right; the account cards were the problem. They draw the LAST radar the desk
// sent, so through a blackout a card kept saying "Connected" in green. Nothing about the platform is known while the
// desk cannot be reached, so every card goes grey and says when it was really last seen — no false green, no false red.
test('accountCardTone: while the desk server is away every account card is grey, whatever it last said', () => {
  for (const nt of ['connected', 'no-connection', 'missing', 'none', undefined]) {
    assert.equal(AP.accountCardTone(nt, 'down'), 'grey', nt + ' is unknown while the desk is away');
    assert.equal(AP.accountCardTone(nt, 'connecting'), 'grey', nt + ' is unknown before the desk answers');
  }
});

test('accountCardTone: with the desk up the card says what the radar says', () => {
  assert.equal(AP.accountCardTone('connected', 'up'), 'green');
  assert.equal(AP.accountCardTone('no-connection', 'up'), 'amber');
  assert.equal(AP.accountCardTone('missing', 'up'), 'red');
  assert.equal(AP.accountCardTone('none', 'up'), 'amber', 'no linked account is something to check, never red');
  assert.equal(AP.accountCardTone('connected'), 'green', 'no server state given: judge the radar alone');
});

test('lastSeenText: plain words, and nothing at all when the radar has never arrived', () => {
  const now = Date.parse('2026-11-26T12:41:00Z');
  assert.equal(AP.lastSeenText(now - 5000, now), 'last seen just now');
  assert.equal(AP.lastSeenText(now - 59000, now), 'last seen just now');
  assert.equal(AP.lastSeenText(now - 60000, now), 'last seen 1 min ago');
  assert.equal(AP.lastSeenText(now - 25 * 60000, now), 'last seen 25 min ago');
  assert.match(AP.lastSeenText(now - 5 * 3600000, now), /^last seen \d\d:\d\d$/);
  for (const bad of [null, undefined, 0, -1, 'soon', NaN]) assert.equal(AP.lastSeenText(bad, now), null, String(bad));
  assert.equal(AP.lastSeenText(now + 9000, now), 'last seen just now', 'a clock skew never prints a future');
});

test('wiring: the card asks for the server link, and the desk publishes it on both sides of a drop', () => {
  const card = read('v3-accounts.jsx');
  assert.match(card, /function usePPServer\(\)/, 'the card follows the server link');
  assert.match(card, /accountCardTone\(c\.nt,\s*server\)==='grey'/, 'the grey branch comes before the green one');
  assert.ok(card.indexOf("accountCardTone(c.nt,server)") < card.indexOf("if(c.nt==='connected')"),
    'a stale green must never be reached first');
  const ws = read('live-ws.js');
  assert.match(ws, /ppServer\('up'\);/);
  assert.match(ws, /ppServer\('down'\);/);
  // Stamped just before the radar lands, so connect-chime.test.js's pin on "PP_RADAR = r" + the chime stays intact.
  assert.match(ws, /window\.PP_RADAR_AT = Date\.now\(\); window\.PP_RADAR = r;/, 'the radar is stamped when it arrives');
  assert.match(ws, /window\.PPConnectChime\.observe\(m\); window\.PP_RADAR_AT = Date\.now\(\);/);
});
