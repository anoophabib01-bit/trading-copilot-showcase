// node --test test/forex-presets.test.js
// Forex desk F2 Task 7: forex firm presets and the account math that uses them. A pack is verified only with the
// firm's own published page as its source. A percentage-market pack (forex, crypto) drives the account's floor,
// target and day stop through firm-rules (end-of-day trailing included); futures accounts keep today's math.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fp = require('../firm-packs');
const fr = require('../firm-rules');
const { buildPpState } = require('../pp-state');

test('the forex category lists FTMO, FundingPips and The5ers; futures lists none of them', () => {
  const cats = fp.catalog().categories;
  const firms = (c) => (cats.find((x) => x.category === c) || { firms: [] }).firms.map((f) => f.firm);
  for (const f of ['FTMO', 'FundingPips', 'The5ers']) assert.ok(firms('forex').includes(f), f + ' under forex');
  for (const f of ['FTMO', 'FundingPips', 'The5ers']) assert.ok(!firms('futures').includes(f), f + ' not under futures');
});

test('FundingPips 2-Step Standard packs: verified from the firm\'s own pages, 10% static, 3% or 5% daily', () => {
  for (const [id, daily] of [['fundingpips-2step-standard-100k-3pct', 3], ['fundingpips-2step-standard-100k-5pct', 5]]) {
    const p = fp.loadPack(id);
    assert.ok(p, id);
    assert.equal(fr.validatePack(p).ok, true, id + ' ' + JSON.stringify(fr.validatePack(p).errors));
    assert.equal(p.category, 'forex');
    assert.equal(p.verified, true);
    assert.match(p.source, /^https:\/\/(help\.)?fundingpips\.com\//);
    assert.equal(p.drawdown.type, 'static');
    assert.equal(p.drawdown.amountPct, 10);
    assert.equal(p.dailyLoss.limitPct, daily);
    assert.equal(p.profitTargetPct, 8, 'Phase 1 (10% discontinued 24 July 2026)');
  }
});

test('The5ers High Stakes pack: the published numbers, and not verified until the page states the rest', () => {
  const p = fp.loadPack('the5ers-high-stakes-100k');
  assert.ok(p);
  assert.equal(fr.validatePack(p).ok, true, JSON.stringify(fr.validatePack(p).errors));
  assert.equal(p.verified, false);
  assert.equal(p.drawdown.amountPct, 10);
  assert.equal(p.dailyLoss.limitPct, 5);
  assert.match(p._verified_comment, /profit target/);
  assert.match(p._verified_comment, /daily loss is measured/);
});

// A MetaTrader card is read on a FOREX desk (R7 finding 13: a futures desk no longer shows one), so these run as one.
function pp(cfg, ext) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-fxpre-'));
  const fx = (cfg.acctSlots || []).some((s) => /^\d+@\S/.test(String(s.brokerAccount || '')));
  const was = process.env.DESK_MARKET;
  if (fx) process.env.DESK_MARKET = 'forex';
  try { return buildPpState(d, cfg, Object.assign({ rules: {}, mode: 'eval' }, ext)); }
  finally { if (fx) { if (was === undefined) delete process.env.DESK_MARKET; else process.env.DESK_MARKET = was; } }
}
const slot = { id: 'ftmo', name: 'FTMO 100K', size: '100K', stage: 'EVAL', brokerAccount: '1515300855@FTMO-Demo' };

test('a forex pack drives the account math: FTMO 1-Step 100K floor 90,000, target 110,000, day stop 3,000', () => {
  const st = pp({ acctSlots: [slot], activeSlotId: 'ftmo', firmPackId: 'ftmo-1step-100k', mode: 'eval' }, { brokerBalance: 100006.54 });
  const a = st.accounts[0];
  assert.equal(a.balance, 100006.54);
  assert.equal(a.floor, 90000);
  assert.equal(a.target, 110000);
  assert.equal(a.math.dayStop, 3000);
});

test('a futures account (no pack, or a futures pack) keeps today\'s math', () => {
  const plain = pp({ acctSlots: [Object.assign({}, slot, { id: 's', brokerAccount: 'LFE1' })], activeSlotId: 's', mode: 'eval' }, { brokerBalance: 100000 });
  assert.equal(plain.accounts[0].floor, 97000);
  assert.equal(plain.accounts[0].target, 106000);
  assert.equal(plain.accounts[0].math.dayStop, 300);
});

test('forex starter rules: no size cap, no contracts block, no commission (each deal carries it); futures starter unchanged', () => {
  const root = path.join(__dirname, '..', '..', 'cloud', 'desk');
  const fx = JSON.parse(fs.readFileSync(path.join(root, 'rules.starter.forex.json'), 'utf8'));
  assert.equal('sizeCap' in fx, false, 'one rulebook (2026-11-18): the trader sets the size; the 2026-11-16 3-lot starter cap is gone');
  assert.equal('contracts' in fx, false);
  assert.equal(Object.keys(fx).some((k) => /commission/i.test(k)), false);
  const fut = JSON.parse(fs.readFileSync(path.join(root, 'rules.starter.json'), 'utf8'));
  assert.deepEqual(Object.keys(fut.contracts), ['MNQ', 'MGC']);
  assert.equal('sizeCap' in fut, false, 'the futures starter is unchanged (it never set sizeCap)');
  const entry = fs.readFileSync(path.join(root, 'entry.sh'), 'utf8');
  assert.match(entry, /rules\.starter\.forex\.json/);
  for (const f of ['Dockerfile', 'Dockerfile.railway', 'stage.ps1']) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /rules\.starter\.forex\.json/, f);
});

// Audit of the live forex desk (2026-11-16), A3: Setup showed FTMO's drawdown and target as "—" (a forex pack
// publishes percentages) and the size ladder ran on the futures table (floor $97,531, lock at start + $100).
test('Setup: a % pack\'s drawdown and target are shown in dollars', () => {
  const st = pp({ acctSlots: [slot], activeSlotId: 'ftmo', firmPackId: 'ftmo-1step-100k', mode: 'eval' }, { brokerBalance: 100000 });
  assert.equal(st.activeRules.drawdown, 10000);
  assert.equal(st.activeRules.target, 110000);
  assert.equal(st.accounts[0].math.buffer, 10000);
  assert.equal(st.accounts[0].math.rulesFrom, 'pack');
});

test('the size ladder uses the pack\'s drawdown and no futures lock for a % pack account', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-parity.jsx'), 'utf8');
  assert.match(src, /const fromPack=!!\(A&&A\.math&&A\.math\.rulesFrom==='pack'\);/);
  assert.match(src, /const mll=A&&\(fromPack\?Number\(A\.math\.buffer\):PP_MAX_LOSS\[String\(A\.size\)\.toUpperCase\(\)\]\);/);
  assert.match(src, /lock=fromPack\?Infinity:Number\(A\.start\)\+100,/);
});
