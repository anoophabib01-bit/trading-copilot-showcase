'use strict';
// RB1 (MASTER-PLAN, approved 2026-11-18): one rulebook per account card on a cloud desk (futures and forex alike).
// A 50K and a 150K card must not share a day stop. rules.json keeps every card's rulebook under `rulebooks`;
// every read sees only the active card's, and every save files it under that card. Anoop's desktop app keeps one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ur = require('../user-rulebook');

const legacy = () => ({ oversizeGuard: { enabled: true }, tradingMode: 'standard',
  rulebook: { scalperSame: true, sizeCap: 3, loosenings: [{ at: 1, field: 'sizeCap', from: 2, to: 3 }] },
  styleRules: { standard: { dayStopUsd: 500 } }, styleRulesPending: [] });

test('a legacy single rulebook moves to the active card, once; the other keys stay at the top', () => {
  const m = ur.migrateToCards(legacy(), 'acc50');
  assert.equal(m.changed, true);
  assert.deepEqual(m.file.rulebook, { perCard: true });
  assert.equal(m.file.rulebooks.acc50.rulebook.sizeCap, 3);
  assert.equal(m.file.rulebooks.acc50.styleRules.standard.dayStopUsd, 500);
  assert.equal(m.file.styleRules, undefined);
  assert.deepEqual(m.file.oversizeGuard, { enabled: true });
  assert.equal(ur.migrateToCards(m.file, 'acc50').changed, false, 'second boot: nothing to move');
});

test('each card reads only its own rulebook; a new card starts empty (D12)', () => {
  const file = ur.migrateToCards(legacy(), 'acc50').file;
  const v50 = ur.toCardView(file, 'acc50');
  assert.equal(v50.rulebook.sizeCap, 3);
  assert.equal(v50.styleRules.standard.dayStopUsd, 500);
  assert.equal(v50.rulebooks, undefined, 'a view never carries the other cards');
  const v150 = ur.toCardView(file, 'acc150');
  assert.deepEqual(v150.rulebook, { scalperSame: true, loosenings: [] });
  assert.equal(v150.styleRules, undefined);
  assert.deepEqual(v150.oversizeGuard, { enabled: true });
});

test('saving one card never changes another, and loosening counts stay per card', () => {
  let file = ur.migrateToCards(legacy(), 'acc50').file;
  const v = ur.toCardView(file, 'acc150');
  const saved = ur.saveRulebook(v, { standard: { dayStopUsd: 1500 } }, { todayIST: '2026-11-18', cloud: true, market: 'futures' }).raw;
  file = ur.fromCardView(file, 'acc150', saved);
  assert.equal(ur.toCardView(file, 'acc150').styleRules.standard.dayStopUsd, 1500);
  assert.equal(ur.toCardView(file, 'acc50').styleRules.standard.dayStopUsd, 500, 'the 50K keeps its own day stop');
  assert.equal(ur.toCardView(file, 'acc50').rulebook.loosenings.length, 1, 'the 50K keeps its own loosening count');
});

test('a read-modify-write of the raw file is written as it is (it already holds every card)', () => {
  const file = ur.migrateToCards(legacy(), 'acc50').file;
  const raw = JSON.parse(JSON.stringify(file)); raw.riskCheck = { severity: { NEWS_WINDOW: 'block' } };
  assert.deepEqual(ur.fromCardView(file, 'acc150', raw), raw);
});

test('no card yet: the rulebook lives under "default"', () => {
  assert.ok(ur.migrateToCards(legacy(), null).file.rulebooks.default);
});

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
test('server: reads see the active card, saves file under it, boot migrates, a switch resends the rules', () => {
  assert.match(src, /function activeCardId\(\) \{/);
  assert.match(src, /file = jsonFileCache\.readJson\(RULES_PATH\); if \(CLOUD_DESK\) file = userRulebook\.toCardView\(file, activeCardId\(\)\);/, 'loadRules');
  assert.match(src, /function readRawRulesFile\(\) \{\n\s*try \{ const f = JSON\.parse\(fs\.readFileSync\(RULES_PATH, 'utf8'\)\) \|\| \{\}; return CLOUD_DESK \? userRulebook\.toCardView\(f, activeCardId\(\)\) : f; \}/);
  assert.match(src, /function saveRules\(rules\) \{\n\s*if \(CLOUD_DESK\) \{[\s\S]*?userRulebook\.fromCardView\(/);
  assert.match(src, /userRulebook\.migrateToCards\(/);
  const sw = src.slice(src.indexOf("case 'account-switch': {"), src.indexOf("case 'account-switch': {") + 900);
  assert.match(sw, /broadcast\(\{ type: 'rules', data: getActiveRules\(\) \}\);/);
  assert.match(sw, /broadcast\(\{ type: 'rulebook', data: buildRulebookNow\(\) \}\);/);
});

test('RB3: the rulebook names its account, on the page and in Jessi\'s line', () => {
  assert.match(src, /out\.account = _card \? \{ id: _card\.id, name: _card\.name \|\| _card\.id, size: _card\.size \|\| null \} : null;/);
  assert.match(src, /### Rulebook loosenings\$\{_whose\}/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-rulebook.jsx'), 'utf8');
  assert.match(page, /rb\.account&&rb\.account\.name\?<b/);
});

// RB2 (approved 2026-11-18, D12 + D13): an empty field shows a suggestion worked out from THIS account's drawdown;
// nothing is applied by itself. Day stop 25% (never above the firm's own daily loss), per-trade stop 5%, give-back
// switches on at 10%. No size hint. Money limits grow with the account: the larger of today's limit and 50% of D.
test('RB2: hints come from each account\'s own drawdown', () => {
  const lucid50 = require('../firm-packs/lucidflex-50k-eod-eval.json');
  const ftmo100 = require('../firm-packs/ftmo-1step-100k.json');
  const h50 = ur.rulebookHints(lucid50);
  assert.equal(h50.drawdown, 2000);
  assert.deepEqual([h50.dayStopUsd.value, h50.perTradeStopUsd.value, h50.givebackArm.value], [500, 100, 200]);
  const h100 = ur.rulebookHints(ftmo100);
  assert.equal(h100.drawdown, 10000, 'a percent drawdown is turned into dollars');
  assert.equal(h100.dayStopUsd.value, 2500, '25% of 10,000 is under the firm\'s 3% ($3,000) daily loss');
  assert.equal(h100.perTradeStopUsd.value, 500);
  assert.equal(ur.rulebookHints({ drawdown: { amount: 10000 }, dailyLoss: { limit: 2000 }, accountSize: 100000 }).dayStopUsd.value, 2000, 'capped at the firm daily loss');
  assert.equal(ur.rulebookHints(null), null, 'no firm, no hint');
  assert.equal(h50.sizeCap, undefined, 'no size hint');
});

test('RB2: money limits grow with a big account, never shrink', () => {
  assert.equal(ur.usdMax(5000, 2000), 5000);
  assert.equal(ur.usdMax(5000, 20000), 10000);
  assert.equal(ur.usdMax(5000, null), 5000);
  const big = { drawdown: 20000 };
  assert.doesNotThrow(() => ur.saveRulebook({}, { standard: { dayStopUsd: 8000 } }, { todayIST: '2026-11-18', cloud: true, market: 'futures', drawdownUsd: big.drawdown }));
  assert.throws(() => ur.saveRulebook({}, { standard: { dayStopUsd: 8000 } }, { todayIST: '2026-11-18', cloud: true, market: 'futures' }));
});

test('RB2: the server sends each account\'s hints and limits; the page shows them as suggestions only', () => {
  assert.match(src, /out\.hints = userRulebook\.rulebookHints\(/);
  assert.match(src, /drawdownUsd: CLOUD_DESK \? userRulebook\.drawdownDollars\(pack\) : null/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'renderer/design/ui_kits/payoutpartner/v3-rulebook.jsx'), 'utf8');
  assert.match(page, /Suggested /);
  assert.doesNotMatch(page, /value=\{[^}]*hints/, 'a hint is never put into the box');
});

// RB4d (2026-11-18): the desk saves the active card's rulebook to the server (desk_save_rulebook) as flat style-rules
// fields for the style in force; the server copy wins when they differ (desk_rules returns it).
test('RB4d: the flat rulebook the server stores, for the style in force', () => {
  const view = { tradingMode: 'standard', rulebook: { scalperSame: true }, styleRules: { standard: { dayStopUsd: 1500, breakMinutes: 10 } } };
  const flat = ur.flatRulebook(view);
  assert.equal(flat.dayStopUsd, 1500);
  assert.equal(flat.breakMinutes, 10);
  assert.equal(flat.perTradeStopUsd, null, 'unset is null, never an off number');
  assert.deepEqual(Object.keys(flat).sort(), Object.keys(require('../style-rules').FIELDS).sort());
  const scalper = ur.flatRulebook({ tradingMode: 'scalper', rulebook: { scalperSame: false }, styleRules: { standard: { dayStopUsd: 1500 }, scalper: { dayStopUsd: 600 } } });
  // N4c (2026-11-24): one set per account on a cloud desk; Scalper mirrors Standard even where scalperSame was false.
  assert.equal(scalper.dayStopUsd, 1500, 'one set per account: the scalper flat is the standard one');
});

test('RB4d: the server copy wins, written into the card for the style in force', () => {
  const view = { tradingMode: 'standard', rulebook: { scalperSame: true }, styleRules: { standard: { dayStopUsd: 1500, breakMinutes: 10 } } };
  const same = ur.applyServerRulebook(view, Object.assign(ur.flatRulebook(view)));
  assert.equal(same.changed, false);
  const r = ur.applyServerRulebook(view, { dayStopUsd: 2000, breakMinutes: null });
  assert.equal(r.changed, true);
  assert.equal(r.view.styleRules.standard.dayStopUsd, 2000);
  assert.equal(r.view.styleRules.standard.breakMinutes, undefined, 'null on the server = not set here');
  assert.equal(ur.applyServerRulebook(view, null).changed, false, 'no server copy yet: the card keeps its own');
});

test('RB4d: the desk sends every cloud save and adopts the server copy on the rules poll', () => {
  assert.match(src, /function pushRulebookToServer\(\) \{/);
  const save = src.slice(src.indexOf('function rulebookSaveNow('), src.indexOf('function rulebookSavedBroadcast('));
  assert.match(save, /if \(CLOUD_DESK\) pushRulebookToServer\(\);/);
  // N4c (2026-11-24): every card adopts its server copy (adoptServerRulebooks -> applyServerRulebook per card).
  assert.match(src, /userRulebook\.adoptServerRulebooks\(/);
  assert.match(src, /Date\.now\(\) - lastRulebookSaveAt > 90000/);
  const adapter = fs.readFileSync(path.join(__dirname, '..', 'nt8-tool-adapter.js'), 'utf8');
  assert.match(adapter, /saveRulebook: \(account, rulebook, card\) => call\('POST', '\/rulebook\?'/);
  const bridge = fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'bridge', 'server.js'), 'utf8');
  assert.match(bridge, /case '\/rulebook':/);
});

// RB6 (2026-11-18): the desk and the harness must judge an account by the same numbers. The desk's flat rulebook (what
// it saves with desk_save_rulebook) goes through the Engine's own reader (supabase/functions/_shared/rulebook.js,
// withRulebook) and through the desk's own resolution (applyUnsetOff); day stop and break must come out the same.
test('RB6: desk and harness read the same day stop and break from one saved rulebook', async () => {
  const { pathToFileURL } = require('node:url');
  const { withRulebook } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'supabase', 'functions', '_shared', 'rulebook.js')).href);
  const cases = [
    { name: 'both set', styleRules: { standard: { dayStopUsd: 1500, breakMinutes: 10 } } },
    { name: 'day stop only', styleRules: { standard: { dayStopUsd: 750 } } },
    { name: 'nothing set (D12)', styleRules: {} },
  ];
  for (const c of cases) {
    const view = { tradingMode: 'standard', rulebook: { scalperSame: true }, styleRules: c.styleRules };
    const flat = ur.flatRulebook(view);
    const server = withRulebook({ account: 'a', daily_stop: 999, cooldown_min: 99, rulebook: flat });
    // The same order as getActiveRules on a cloud desk: the style overlay, then unset rules turned off.
    const styles = ur.resolveCloudStyles(view, '2026-11-18');
    const overlaid = require('../style-rules').overlayActiveStyle({ dayStop: {}, cooldownMinutes: 15 }, 'standard', styles);
    const desk = ur.applyUnsetOff(overlaid, { styleValues: styles.standard, rulebook: {}, webTiers: null, firmMaxContracts: null, market: 'futures' });
    const deskStop = desk.dayStop.eval >= ur.OFF ? null : desk.dayStop.eval;
    assert.equal(server.daily_stop, deskStop, c.name + ': day stop');
    assert.equal(server.cooldown_min, desk.cooldownMinutes, c.name + ': break');
  }
});
