'use strict';
// ── "Stop for today", the kill switch beside Search (2026-11-26) ────────────────────────────────────────────────
// Anoop: "Kill switch should be made beside search that close ninja trader and metatrader after re-confirming with
// the user because that can help trader control the loss and keep the profit."
//
// It CANNOT close NinjaTrader or MetaTrader, and must never imply that it did. The Connector is read-only: it posts
// to Supabase and nothing travels back down to the trader's PC, so a button claiming to shut the platform would be a
// lie at the worst possible moment — and closing a terminal does not flatten anything, it leaves the position live at
// the broker with the trader blind to it. So the honest kill switch raises the same full-screen stop the harness
// raises, marked as the trader's own, and says in as many words what they still have to do themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../day-stop-overlay');

const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const NOW = Date.parse('2026-11-26T18:30:00Z');
const CTX = { account: 'Sim101', nowMs: NOW, dayPnl: -200, platform: 'NinjaTrader 8' };

test('pressing it marks today stopped for this account, as the trader\'s own stop', () => {
  const st = O.onTraderStop(null, CTX);
  assert.equal(st.account, 'Sim101');
  assert.equal(st.by, 'trader');
  assert.equal(st.acked, false);
  assert.equal(st.day, O.tradingDay(NOW));
  assert.equal(st.cap, null, 'no rule was broken, so there is no cap to quote');
  assert.ok(O.active(st, 'Sim101', NOW), 'the screen is covered');
});

test('it never says the trader lost their stop — they may be stopping to keep a profit', () => {
  const green = O.copyFor(O.onTraderStop(null, Object.assign({}, CTX, { dayPnl: 450 })));
  assert.equal(green.title, '⛔ YOU STOPPED FOR TODAY');
  assert.match(green.reason, /^You chose to stop trading for today\./);
  assert.match(green.reason, /\$450 up today\. Keeping it is the trade\./);
  assert.doesNotMatch(green.reason, /lost|daily stop|limit/i, 'no loss language on a green day');
  const red = O.copyFor(O.onTraderStop(null, CTX));
  assert.match(red.reason, /-\$200 today\./);
  assert.doesNotMatch(red.reason, /You have lost/, 'still their decision, not a breach');
});

test('the words say plainly that the desk closes nothing', () => {
  const c = O.copyFor(O.onTraderStop(null, CTX));
  assert.match(c.sub, /Flatten every position and close NinjaTrader 8 yourself/);
  assert.match(c.sub, /this desk warns, it never closes anything for you/);
});

test('the harness day stop is untouched by all this', () => {
  const line = { code: 'day_stop', level: 'hit', account: 'Sim101', text: 'Day stop $500 reached', day: O.tradingDay(NOW), trade_id: 't1' };
  const c = O.copyFor(O.onLine(null, line, Object.assign({}, CTX, { dayPnl: -600 })));
  assert.equal(c.title, '⛔ DAILY LOSS STOP');
  assert.match(c.reason, /You have lost \$600 against your \$500 daily stop/);
});

test('a second press is not a second stop, and it does not reopen an acknowledged day', () => {
  const first = O.onTraderStop(null, CTX);
  assert.equal(O.onTraderStop(first, Object.assign({}, CTX, { nowMs: NOW + 60000 })), first, 'same object, unchanged');
  const acked = O.ack(first, 'i am done', NOW + 10 * 60000);
  assert.equal(acked.ok, true);
  assert.equal(O.onTraderStop(acked.state, CTX), acked.state, 'an acknowledged day stays acknowledged');
  assert.equal(O.active(acked.state, 'Sim101', NOW), false);
});

test('a day stop already raised by the harness is not overwritten by the button', () => {
  const line = { code: 'day_stop', level: 'hit', account: 'Sim101', text: 'Day stop $500 reached', day: O.tradingDay(NOW), trade_id: 't1' };
  const fromHarness = O.onLine(null, line, CTX);
  assert.equal(O.onTraderStop(fromHarness, CTX), fromHarness);
  assert.equal(O.copyFor(fromHarness).title, '⛔ DAILY LOSS STOP', 'it keeps the breach wording');
});

test('it needs an account, and the next trading day starts clean', () => {
  assert.equal(O.onTraderStop(null, Object.assign({}, CTX, { account: null })), null, 'no account: nothing to stop');
  const st = O.onTraderStop(null, CTX);
  assert.equal(O.active(st, 'Sim101', NOW + 36 * 3600 * 1000), false, 'tomorrow the desk is open again');
  assert.equal(O.active(st, 'Apex-2', NOW), false, 'another account is not stopped');
});

test('the confirm says what the desk will do and what it cannot do, before anything happens', () => {
  const src = read('v2-shell.jsx');
  assert.match(src, /const PP_STOP_CONFIRM = 'Stop trading for today\?/);
  assert.ok(src.includes('The desk will NOT close your platform and will NOT close your positions'), 'the limit, in capitals');
  assert.ok(src.includes('close your platform yourself.'), 'what the trader must do');
  assert.ok(src.includes('This cannot be undone until the next trading day.'), 'and that it sticks');
  assert.match(src, /function ppStopToday\(\)\{\s*if\(!window\.confirm\(PP_STOP_CONFIRM\)\)return;/, 'confirm first, always');
});

test('the button sits beside Search and only on a live desk', () => {
  const src = read('v2-shell.jsx');
  assert.ok(src.indexOf('<PPSearch setTab={setTab}/>') < src.indexOf('data-tour="stoptoday"'), 'beside Search');
  assert.match(src, /\{window\.PP_LIVE&&<button data-tour="stoptoday"/, 'never on the mock-up');
  assert.ok(src.includes('■ Stop for today'));
  assert.ok(src.includes("It does not close your platform."), 'the tooltip says so too');
});

test('the client sends one plain message and never an order, and says so if the desk is away', () => {
  const ws = read('live-ws.js');
  assert.match(ws, /stopToday: function \(\) \{\s*\n\s*if \(!fire\(\{ type: 'stop-today' \}\)\)/);
  assert.match(ws, /Not connected to your desk .* stop not recorded\. Close your platform yourself\./,
    'a failed send must not leave the trader believing they are stopped');
});

test('the server raises the same overlay, and reads one day figure for both paths', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /case 'stop-today': \{/);
  assert.match(server, /dayStopOverlay\.onTraderStop\(dayStopState, \{ account: deskAccount\(\), nowMs: Date\.now\(\), dayPnl: deskDayPnl\(\), platform: marketProfile\.profile\(\)\.platformName \}\)/);
  assert.match(server, /function deskDayPnl\(\)/);
  assert.match(server, /const pnl = deskDayPnl\(\);/, 'the harness path reads the same figure');
  // The one rule this whole feature turns on: it must not reach the platform.
  const block = server.slice(server.indexOf("case 'stop-today': {"), server.indexOf("case 'day-stop-ack':"));
  assert.match(block, /if \(!CLOUD_DESK\) break;/, 'cloud desks only');
  for (const bad of ['placeOrder', 'trading_place_market_order', 'flattenAll', 'closePosition', 'handleTradeConfirm', 'mcpBridge.call']) {
    assert.ok(!block.includes(bad), 'the handler must not reach the platform: ' + bad);
  }
});
