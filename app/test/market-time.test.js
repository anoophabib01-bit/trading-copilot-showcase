// node --test test/market-time.test.js
// Forex desk F1 Task 8 (amendments 2 and 3, 2026-11-16).
//
// TIME. The desk's trading day rolls at a fixed 03:45 IST (tradingDayStampIST, core/day-rollup.tradingDayKey) and
// F1 leaves that alone: routing dayEndsET into it would MOVE the day boundary. What really encodes "18:00 ET" is the
// CME bar-session grouping in three functions; those read the hour from the market profile and must give exactly
// today's dates (pinned below from the code before the change).
//
// FEATURES. Every futures-only subsystem keeps its existing gate; the profile's switch is &&-ed next to it. With
// every flag true (F1) nothing changes at runtime, so the wraps are pinned by their source text, the same way
// size-words.test.js pins the config payload.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(APP, f), 'utf8');
const utcMs = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi);

test('odds-check.cmeSessionDate: 18:00 ET opens the next session (unchanged)', () => {
  const O = require('../odds-check');
  // 2026-11-13 is EST (offset -300): 22:59Z = 17:59 ET, 23:00Z = 18:00 ET.
  assert.equal(O.cmeSessionDate(utcMs(2026, 11, 13, 22, 59), -300), '2026-11-13');
  assert.equal(O.cmeSessionDate(utcMs(2026, 11, 13, 23, 0), -300), '2026-11-14');
  assert.equal(O.cmeSessionDate(utcMs(2026, 1, 5, 23, 0)), '2026-01-06'); // default offset EST
  assert.match(src('odds-check.js'), /dayEndsET/, 'the 18:00 hour is read from the market profile');
});

test('level-watch.tradeDate: a bar belongs to the ET date six hours later (unchanged)', () => {
  const LW = require('../level-watch');
  const s = (ms) => Math.floor(ms / 1000); // level-watch takes unix seconds
  assert.equal(LW.tradeDate(s(utcMs(2026, 11, 13, 22, 59))), '2026-11-13'); // EST
  assert.equal(LW.tradeDate(s(utcMs(2026, 11, 13, 23, 0))), '2026-11-14');
  assert.equal(LW.tradeDate(s(utcMs(2026, 7, 1, 21, 59))), '2026-07-01');   // EDT: 17:59 ET
  assert.equal(LW.tradeDate(s(utcMs(2026, 7, 1, 22, 0))), '2026-07-02');
  assert.match(src('level-watch.js'), /dayEndsET/, 'the 18:00 hour is read from the market profile');
});

test('key-levels.tradeDate: the session start hour comes from the profile (unchanged dates)', () => {
  const KL = require('../key-levels');
  const s = (ms) => Math.floor(ms / 1000); // key-levels takes unix seconds (same as its own test)
  assert.equal(KL.tradeDate(s(utcMs(2026, 11, 1, 23, 0))), '2026-11-02');
  assert.equal(KL.tradeDate(s(utcMs(2026, 11, 1, 22, 59))), '2026-11-01');
  assert.equal(KL.tradeDate(s(utcMs(2026, 7, 1, 22, 0))), '2026-07-02');
  assert.equal(KL.tradeDate(s(utcMs(2026, 7, 1, 21, 59))), '2026-07-01');
  assert.match(src('key-levels.js'), /dayEndsET/, 'the 18:00 hour is read from the market profile');
});

test('the futures trading day starts at 18:00 New York (the firms\' session start), not moved by F1', () => {
  const D = require('../core/day-rollup');
  // US winter: 23:00Z = 18:00 EST = 04:30 IST next day -> the 14th; 22:59Z = 04:29 IST -> still the 13th.
  assert.equal(D.tradingDayKey(utcMs(2026, 11, 13, 23, 0)), '2026-11-14');
  assert.equal(D.tradingDayKey(utcMs(2026, 11, 13, 22, 59)), '2026-11-13');
  assert.doesNotMatch(src('core/day-rollup.js'), /dayEndsET|market-profile/, 'the IST day key does not read the profile');
});

test('futures-only subsystems are switched by the profile, next to their existing gates', () => {
  const s = src('server.js');
  const pins = {
    // F2 (spike 2026-11-16): in NT8_MODE mcpBridge is the bridge adapter, the cloud desk's only data path, not
    // TradingView. The switch means the TradingView backup, so it applies only outside NT8_MODE.
    'tradingView (monitor block)': /if \(MNQ_DISABLE_TV \|\| \(!ADAPTER_IS_DATA_PATH && !marketProfile\.profile\(\)\.features\.tradingView\)\)/,
    'tradingView (bridge start)': /if \(ADAPTER_IS_DATA_PATH \|\| marketProfile\.profile\(\)\.features\.tradingView\) await mcpBridge\.start\(\);/,
    'telegram': /if \(TELEGRAM_ENABLED && marketProfile\.profile\(\)\.features\.telegram\) telegramBot\.start\(/,
    'ntMarketData': /if \(marketProfile\.profile\(\)\.features\.ntMarketData\) startNt8BridgeFeed\(\);/,
    'csvImport': /!marketProfile\.profile\(\)\.features\.csvImport\)/,
    'backtest': /marketProfile\.profile\(\)\.features\.backtest/,
  };
  for (const [name, re] of Object.entries(pins)) assert.match(s, re, name);
  const autonomy = s.match(/!marketProfile\.profile\(\)\.features\.autonomy\)/g) || [];
  // 2026-11-20: handleTradeConfirm was removed with the rest of the order code; autoTriggerDebate still checks the switch.
  assert.ok(autonomy.length >= 1, 'autonomy: autoTriggerDebate checks the switch, found ' + autonomy.length);
});

test('every feature flag is true on the futures profile (F1 switches nothing off)', () => {
  const p = require('../market-profile').profile({});
  for (const [k, v] of Object.entries(p.features)) assert.equal(v, true, k);
});

// F2 (spike 2026-11-16): a forex desk crashed at start-up — these three read dayEndsET at load and the forex profile
// had none. Forex bars roll at the New York close, 17:00 ET (the forex week opens Sunday 17:00 ET; it is broker
// midnight for GMT+2/+3 servers such as FTMO). Loaded in a fresh process because they read the profile at load.
test('forex: the three CME-day modules load and roll the bar date at 17:00 ET', () => {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', `
    const KL = require('./key-levels'), LW = require('./level-watch'), O = require('./odds-check');
    const s = (iso) => Math.floor(Date.parse(iso) / 1000);
    console.log(JSON.stringify([
      KL.tradeDate(s('2026-11-16T21:59:00Z')), KL.tradeDate(s('2026-11-16T22:00:00Z')),
      LW.tradeDate(s('2026-11-16T21:59:00Z')), LW.tradeDate(s('2026-11-16T22:00:00Z')),
      O.cmeSessionDate(Date.parse('2026-11-16T21:59:00Z'), -300), O.cmeSessionDate(Date.parse('2026-11-16T22:00:00Z'), -300),
    ]));`], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { DESK_MARKET: 'forex' }), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out.trim()), ['2026-11-16', '2026-11-17', '2026-11-16', '2026-11-17', '2026-11-16', '2026-11-17']);
});

// F2 Task 6: a forex desk's records roll at broker midnight. day-rollup stays pure (it is UMD, so it cannot read
// the profile): the server injects the rollover once the MT5 hello has said the broker's clock.
test('day-rollup: 18:00 New York by default; a broker rollover is used once it is set', () => {
  const D = require('../core/day-rollup');
  assert.equal(D.getDefaultRollover(utcMs(2026, 11, 16, 12, 0)), 270, 'US winter: 18:00 EST = 04:30 IST');
  assert.equal(D.getDefaultRollover(utcMs(2026, 7, 16, 12, 0)), 210, 'US summer: 18:00 EDT = 03:30 IST');
  try {
    D.setDefaultRollover(210); // FTMO winter: 22:00 UTC = 03:30 IST
    assert.equal(D.tradingDayKey(utcMs(2026, 11, 16, 21, 59)), '2026-11-16');
    assert.equal(D.tradingDayKey(utcMs(2026, 11, 16, 22, 0)), '2026-11-17');
    assert.equal(D.tradingDayKey(utcMs(2026, 11, 16, 22, 10)), '2026-11-17', '03:40 IST is past the broker roll (03:30)');
    assert.equal(D.tradingDayKey(utcMs(2026, 11, 16, 22, 10), 225), '2026-11-16', 'an explicit rollover still wins (03:40 < 03:45)');
    D.setDefaultRollover(NaN);
    assert.equal(D.getDefaultRollover(), 210, 'junk never replaces a known rollover');
  } finally {
    D.setDefaultRollover(null); // back to 18:00 New York
  }
});

test('the server rolls its own day with day-rollup and sets the broker rollover on forex only', () => {
  const s = src('server.js');
  const fn = s.slice(s.indexOf('function tradingDayStampIST('), s.indexOf('\n}', s.indexOf('function tradingDayStampIST(')));
  // require(), not the dayRollup const: that is declared ~9,000 lines below and this runs during start-up (TDZ).
  assert.match(fn, /return require\('\.\/core\/day-rollup'\)\.tradingDayKey\(/);
  assert.match(s, /if \(marketProfile\.profile\(\)\.market === 'forex' && result\.summary && result\.summary\.header && result\.summary\.header\.serverOffsetMin != null\) \{/);
  assert.match(s, /dayRollup\.setDefaultRollover\(marketProfile\.profile\(\)\.rolloverMinIST\(Number\(result\.summary\.header\.serverOffsetMin\)\)\);/);
});
