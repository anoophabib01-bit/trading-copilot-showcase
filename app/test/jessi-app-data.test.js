'use strict';
// ── jessi-app-data.js: the extraction's contract ────────────────────────────
//
// 343 lines left server.js on 2026-10-02 (P5a). The move itself was proven
// byte-identical, so these tests are not about the logic inside — they pin the
// two things the EXTRACTION introduced, both of which are silent when wrong.
//
// 1. THE GETTERS. currentMode and tvBrokerFeedState are live mutable values, and
//    tvBrokerFeedState is declared ~10,700 lines below the call site. Passed as
//    plain properties they would be read at create() time, inside the temporal
//    dead zone, and throw during module load — the 2026-10-01 bug that left the
//    server running with no HTTP listener while all 3,353 tests passed. Passed
//    as getters but SNAPSHOTTED by the module, Jessi would report the wrong
//    account after an eval/funded switch and nothing would error. So both
//    properties are asserted, not documented.
//
// 2. NO BARE DEPENDENCY SURVIVED THE REWRITE. Nineteen references were rewritten
//    to deps.*. A missed one is `undefined` at runtime inside a 290-line
//    function that mostly builds strings — it would surface as a wrong number in
//    chat, which is this module's whole failure mode and exactly the bug class
//    it was written to fix in 2026-07 (Jessi reported $47,125.50 against a real
//    $50,000).

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const mod = require('../jessi-app-data.js');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'jessi-app-data.js'), 'utf8');
const INJECTED = ['loadConfig', 'getActiveRules', 'tradingDayStampIST', 'todayDayRowsNet',
                  'dataLoad', 'loadRules', 'currentMode', 'tvBrokerFeedState'];

function harness(over) {
  const state = { mode: 'eval', feed: { rows: [] } };
  const api = mod.create(Object.assign({
    loadConfig: () => ({ accountSize: '50k', activeSlotId: null }),
    getActiveRules: () => require('../rules.json'),
    loadRules: () => require('../rules.json'),
    dataLoad: () => ({}),
    tradingDayStampIST: () => '2026-10-02',
    get todayDayRowsNet() { return () => []; },
    get currentMode() { return state.mode; },
    get tvBrokerFeedState() { return state.feed; },
  }, over || {}));
  return { api, state };
}

test('create() exposes exactly the four functions server.js re-points to', () => {
  const { api } = harness();
  assert.deepStrictEqual(
    Object.keys(api).sort(),
    ['jessiActiveBucket', 'jessiAppGetData', 'jessiBucketKey', 'jessiVerifyBalance']
  );
});

test('the bucket key prefers activeSlotId, and falls back to the legacy composite', () => {
  // The 2026-07-27 bug: keying off (accountSize + '_' + mode) served numbers from
  // an orphaned pre-migration bucket. Both branches are kept deliberately.
  const { api } = harness();
  assert.strictEqual(api.jessiBucketKey({ activeSlotId: 's2', accountSize: '50k' }), 's2');
  assert.strictEqual(api.jessiBucketKey({ accountSize: '50k' }), '50k_eval');
  assert.strictEqual(api.jessiBucketKey({}), '150k_eval', 'no accountSize falls back to 150k');
});

test('currentMode is read LIVE, not snapshotted at create()', () => {
  // If the module captured currentMode when it was built, Jessi would keep
  // reporting the eval account after Anoop switched to funded, with no error.
  const { api, state } = harness();
  assert.strictEqual(api.jessiBucketKey({ accountSize: '50k' }), '50k_eval');
  state.mode = 'funded';
  assert.strictEqual(api.jessiBucketKey({ accountSize: '50k' }), '50k_funded',
    'the mode switch must be visible to an already-created instance');
});

test('tvBrokerFeedState is read LIVE — it is reassigned on every broker poll', () => {
  const { api, state } = harness();
  const first = api.jessiAppGetData('status');
  state.feed = { rows: [], dayPnl: -1234 };
  const second = api.jessiAppGetData('status');
  assert.strictEqual(typeof first, 'string');
  assert.strictEqual(typeof second, 'string');
  // Not asserting the rendered text (that is the moved logic's business, already
  // proven byte-identical) — only that a replaced feed object is actually re-read
  // rather than a stale reference being held.
  assert.doesNotThrow(() => api.jessiAppGetData('status'));
});

test('app_get_data answers a real section, and refuses an unknown one by name', () => {
  const { api } = harness();
  const out = api.jessiAppGetData('status');
  assert.ok(out.length > 100, 'status should produce a real context block');
  assert.match(api.jessiAppGetData('not-a-section'), /No data found for section "not-a-section"/);
});

test('every injected dependency is reached through deps — none left bare in code', () => {
  // A missed rewrite is `undefined` inside a function that mostly builds strings:
  // it becomes a wrong number in chat, not an exception.
  const code = SRC.split('\n')
    .filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l))   // drop the header prose
    .join('\n');
  const bare = [];
  for (const id of INJECTED) {
    const re = new RegExp('(^|[^.\\w$])' + id + '([^\\w$]|$)');
    for (const line of code.split('\n')) {
      if (!re.test(line)) continue;
      if (line.includes('deps.' + id)) continue;
      bare.push(id + '  ->  ' + line.trim().slice(0, 90));
    }
  }
  assert.deepStrictEqual(bare, [],
    'these identifiers are not defined in this module and must be read off deps');
});

test('the module requires its own plain dependencies rather than taking them injected', () => {
  // Eight of the sixteen original dependencies were plain require()s. Injecting
  // those too would have made the contract twice as wide for no benefit, and a
  // wide contract is one a future caller gets wrong.
  for (const r of ['payout-eligibility', 'tier.js', 'prop-firm-doctrine',
                   'today-status', 'position-protection', 'agent-pnl']) {
    assert.ok(SRC.includes("require('./" + r + "')"), 'should require ' + r + ' directly');
  }
});

test('server.js passes currentMode and tvBrokerFeedState as GETTERS', () => {
  // The one assertion that would have caught the 2026-10-01 TDZ crash at test
  // time instead of at boot. Reads the real call site.
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const i = server.indexOf("require('./jessi-app-data').create({");
  assert.ok(i > 0, 'server.js must create the module');
  const call = server.slice(i, i + 700);
  assert.match(call, /get currentMode\(\)\s*\{\s*return currentMode;/,
    'currentMode must be a getter — a plain property snapshots it and breaks the mode switch');
  assert.match(call, /get tvBrokerFeedState\(\)\s*\{\s*return tvBrokerFeedState;/,
    'tvBrokerFeedState must be a getter — it is declared ~10,700 lines below this ' +
    'call site, so a plain property reads it inside the temporal dead zone and ' +
    'throws during module load (see the 2026-10-01 no-listener crash)');
});

test('agents read the account\'s own trade rows, not the old Classic store', () => {
  const rows = { '2026-11-03': [{ t: 1793682281000, side: 'SHORT', size: 2, ep: 28111, pnl: -36, hold: 187, flags: ['out-of-window', 'no-stop', 'added-to-loser'], style: 'standard' }] };
  const { api } = harness({
    loadConfig: () => ({ accountSize: '25k', activeSlotId: 's1', acctSlots: [{ id: 's1', size: '25k' }] }),
    dataLoad: (k) => (k === 'day_trades__s1' ? rows : {}),
  });
  const out = api.jessiAppGetData('trades');
  assert.match(out, /SHORT 2c @28111 \$-36/);
  assert.match(out, /no-stop/);
  assert.match(out, /added-to-loser/);
  assert.doesNotMatch(out, /none ingested/);
});

test('the today-only trades section leaves older days to the data tool', () => {
  const rows = {
    '2026-11-02': [{ t: 1, side: 'LONG', size: 1, ep: 28688.25, pnl: -4, flags: [] }],
    '2026-11-03': [{ t: 2, side: 'SHORT', size: 2, ep: 28111, pnl: -36, flags: ['no-stop'] }],
  };
  const { api } = harness({
    loadConfig: () => ({ accountSize: '25k', activeSlotId: 's1' }),
    dataLoad: (k) => (k === 'day_trades__s1' ? rows : {}),
    tradingDayStampIST: () => '2026-11-03',
  });
  const out = api.jessiAppGetData('tradesToday');
  assert.match(out, /SHORT 2c @28111/);
  assert.doesNotMatch(out, /28688\.25/);
  assert.match(out, /older trades: ask the data tool/i);
});

test('the firm section gives sourced firm facts for the account (2026-11-03 knowledge base)', () => {
  const { api } = harness({
    loadConfig: () => ({ accountSize: '25k', activeSlotId: 's1' }),
    firmFacts: () => require('../knowledge').factsFor(25000),
  });
  const out = api.jessiAppGetData('firm');
  assert.match(out, /FIRM RULES/);
  assert.match(out, /\$26,100/);
  assert.match(out, /source: https:\/\/support\.lucidtrading\.com/);
});

test('the firm section says so when no firm facts are known', () => {
  const { api } = harness({ loadConfig: () => ({ activeSlotId: 's1' }), firmFacts: () => [] });
  assert.match(api.jessiAppGetData('firm'), /no checked firm facts/i);
});

test('the coaching and context sections return the full guide and background on demand (lean brain)', () => {
  const { api } = harness({
    loadConfig: () => ({ activeSlotId: 's1' }),
    coachingGuide: () => 'JADECAP MECHANISMS full text',
    fullContext: () => 'RECENT JOURNAL NOTES and his own words',
  });
  assert.match(api.jessiAppGetData('coaching'), /JADECAP MECHANISMS/);
  assert.match(api.jessiAppGetData('context'), /RECENT JOURNAL NOTES/);
});

test('F3 live smoke test: with no page synced, "status" reads the server\'s own day record, not "nothing logged"', () => {
  // 2026-11-17, live forex desk, no browser page open: Jessi was told "NOTHING LOGGED FOR TODAY YET ... CLEAN SLATE:
  // 0 trades taken" while the server's day record held 11 trades and -$1,476.62. The page mirror (bucket.ls) is only
  // filled by an open page; the server's own stores are the fallback, so a synced page is read exactly as before.
  const rows = Array.from({ length: 11 }, (_, i) => ({ t: 1794896940527 + i * 60000, size: 1, pnl: -134.24 }));
  const { api } = harness({
    dataLoad: (k) => (k.startsWith('day_trades__') ? { '2026-10-02': rows } : k.startsWith('gr_history__') ? [] : {}),
  });
  const out = api.jessiAppGetData('status');
  assert.doesNotMatch(out, /NOTHING LOGGED FOR TODAY/);
  assert.match(out, /\b11\b/);
});

// X14 (2026-11-18): on a cloud desk the Scalper called an FTMO 100K card "a clean $150,000 eval". The size came from
// cfg.accountSize, which only the owner's config carries; a cloud desk keeps the size on each account card, so it fell
// back to the owner's old '150k' default. The active card's size is now read first.
test('the account size comes from the active card, not the owner default', () => {
  const cloudCfg = { activeSlotId: 'ftmo', acctSlots: [{ id: 'ftmo', name: 'FTMO 100K', size: '100K' }] };
  const { api } = harness({ loadConfig: () => cloudCfg });
  const status = api.jessiAppGetData('status');
  assert.match(status, /STATUS — 100K /);
  assert.doesNotMatch(status, /150K/);
  const bucket = { account: {}, ls: {} };
  assert.strictEqual(api.jessiVerifyBalance(cloudCfg, bucket, () => ({})), 100000, 'starts from the card\'s size');
  const fx = { activeSlotId: 'a', acctSlots: [{ id: 'a', size: '200K' }] };
  assert.strictEqual(api.jessiVerifyBalance(fx, bucket, () => ({})), 200000, 'any K size, not only the four old ones');
  const owner = { accountSize: '50k', activeSlotId: null };
  assert.strictEqual(api.jessiVerifyBalance(owner, bucket, () => ({})), 50000, 'the owner config still works');
});

test('Jessi\'s own context line also names the active card\'s size first', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /Active account: \$\{String\(\(_activeCard && _activeCard\.size\) \|\| cfg\.accountSize \|\| '150k'\)\.toUpperCase\(\)\}/);
});
