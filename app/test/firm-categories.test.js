'use strict';
// ── firm-categories.test.js (2026-09-29) ───────────────────────────────────
// Prop Firm Match splits the industry into futures / forex / crypto, and the
// app now takes the same split. The category decides the UNIT a limit is
// written in — dollars and contracts, or percent and lots — NOT which engine
// runs. These tests pin that claim: the same three drawdown mechanics serve
// all three worlds, and a pack can never carry two units at once.

const { test } = require('node:test');
const assert = require('node:assert');

const fr = require('../firm-rules.js');
const fp = require('../firm-packs.js');

function fxPack(over) {
  return Object.assign({
    packId: 'test-fx', category: 'forex', firm: 'Test FX', product: 'Challenge 100K',
    startBalance: 100000, verified: true, source: 'https://example.test', confirmedOn: '2026-09-29',
    drawdown: { type: 'static', amountPct: 10, locksAtBalance: null, measuredOn: 'equity' },
    dailyLoss: { limitPct: 5, failsAccount: true, measuredOn: 'equity' },
  }, over || {});
}

// ── the category itself ────────────────────────────────────────────────────

test('a category is required, and only the three are legal', () => {
  const bad = fr.validatePack(Object.assign(fxPack(), { category: 'stocks' }));
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.errors.some(e => /category must be one of/.test(e)));
  assert.strictEqual(fr.validatePack(Object.assign(fxPack(), { category: undefined })).ok, false);
});

test('all three categories ship at least one pack, and every pack declares one', () => {
  const seen = {};
  for (const row of fp.listPacks()) {
    const p = fp.loadPack(row.packId);
    assert.ok(fr.MARKETS.includes(p.category), row.packId + ' has no valid category');
    seen[p.category] = (seen[p.category] || 0) + 1;
  }
  for (const m of fr.MARKETS) {
    assert.ok(seen[m] > 0, 'no pack ships for the "' + m + '" category');
  }
});

// ── percent limits ─────────────────────────────────────────────────────────

test('a percent limit resolves against the INITIAL balance, not the live one', () => {
  // 10% of a $100,000 start is $10,000 whatever the account is worth today. A
  // percentage of the LIVE balance would shrink the allowance after a loss,
  // tightening the floor exactly when the trader is worst placed — which is not
  // what any firm studied does.
  const r = fr.resolveDrawdown({ pack: fxPack(), liveBalance: 94000 });
  assert.strictEqual(r.amount, 10000);
  assert.strictEqual(r.floor, 90000, 'a $6,000 loss must not move a static floor');
  assert.strictEqual(r.headroom, 4000);
  assert.strictEqual(r.amountPct, 10);
});

test('a pack carrying BOTH a percentage and a dollar figure is rejected', () => {
  const v = fr.validatePack(fxPack({ drawdown: { type: 'static', amount: 10000, amountPct: 10 } }));
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.some(e => /pick one, they will drift/.test(e)));
});

test('a percentage outside 0-100 exclusive is rejected', () => {
  assert.strictEqual(fr.validatePack(fxPack({ drawdown: { type: 'static', amountPct: 0 } })).ok, false);
  assert.strictEqual(fr.validatePack(fxPack({ drawdown: { type: 'static', amountPct: 100 } })).ok, false);
  assert.strictEqual(fr.validatePack(fxPack({ drawdown: { type: 'static', amountPct: 10 } })).ok, true);
});

test('a unit that disagrees with the category warns without failing', () => {
  // Legal, because a firm could publish either — but a forex pack written in
  // dollars is size-specific and is almost always a transcription slip.
  const v = fr.validatePack(fxPack({ drawdown: { type: 'static', amount: 10000 } }));
  assert.strictEqual(v.ok, true);
  assert.ok(v.warnings.some(w => /states drawdown in dollars/.test(w)));
});

// ── one engine, three worlds ───────────────────────────────────────────────

test('the SAME three mechanics serve a forex pack', () => {
  const statik = fr.resolveDrawdown({ pack: fxPack(), liveBalance: 108000 });
  const eod = fr.resolveDrawdown({
    pack: fxPack({ drawdown: { type: 'end-of-day-trailing', amountPct: 10, locksAtBalance: null } }),
    dailyNets: [8000], liveBalance: 108000,
  });
  const intra = fr.resolveDrawdown({
    pack: fxPack({ drawdown: { type: 'intraday-trailing', amountPct: 10, locksAtBalance: null } }),
    liveBalance: 108000, peakEquity: 112000,
  });
  assert.strictEqual(statik.floor, 90000, 'static never moves');
  assert.strictEqual(eod.floor, 98000, 'EOD trails the close');
  assert.strictEqual(intra.floor, 102000, 'intraday trails the unrealised peak');
  assert.ok(intra.floor > eod.floor && eod.floor > statik.floor,
    'strictness must order the same way in every category');
  assert.strictEqual(statik.category, 'forex', 'the category rides along so a caller knows the unit');
});

test('an intraday forex pack refuses without the peak, exactly like futures', () => {
  const r = fr.resolveDrawdown({
    pack: fxPack({ drawdown: { type: 'intraday-trailing', amountPct: 10 } }),
    dailyNets: [500], liveBalance: 100000,
  });
  assert.strictEqual(r.floor, null);
  assert.deepStrictEqual(r.needs, ['peakEquity']);
});

test('a crypto pack computes like any other — the category is not a special case', () => {
  const crypto = fp.loadPack('breakout-1step-classic-100k');
  assert.ok(crypto, 'the crypto pack did not load');
  assert.strictEqual(crypto.category, 'crypto');
  const r = fr.resolveDrawdown({ pack: crypto, liveBalance: 103000 });
  assert.strictEqual(r.amount, 6000, '6% of 100,000');
  assert.strictEqual(r.floor, 94000, 'static, so profit does not move it');
  assert.strictEqual(r.headroom, 9000);
});

test('the unverified crypto pack still says so out loud', () => {
  // It ships because two independent sources agree on the Classic figures, and
  // it carries the banner because neither is the firm's own rules page.
  assert.match(fr.describePack(fp.loadPack('breakout-1step-classic-100k')), /UNCONFIRMED/);
  assert.match(fr.describePack(fp.loadPack('breakout-1step-classic-100k')), /\[crypto\]/);
});

// ── measurement basis: the forex world's loudest argument ──────────────────

test('an equity-measured pack counts the open loser; a balance-measured one does not', () => {
  const equity = fr.resolveDrawdown({ pack: fxPack(), liveBalance: 100000, liveEquity: 97000 });
  const balance = fr.resolveDrawdown({
    pack: fxPack({ drawdown: { type: 'static', amountPct: 10, measuredOn: 'balance' } }),
    liveBalance: 100000, liveEquity: 97000,
  });
  assert.strictEqual(equity.headroom, 7000, 'floating loss is already eating the headroom');
  assert.strictEqual(equity.measuredOn, 'equity');
  assert.strictEqual(balance.headroom, 10000, 'a balance-based firm lets the trade breathe');
  assert.strictEqual(balance.measuredOn, 'balance');
});

test('an UNSTATED basis resolves to equity — the stricter reading', () => {
  const r = fr.resolveDrawdown({
    pack: fxPack({ drawdown: { type: 'static', amountPct: 10 } }),
    liveBalance: 100000, liveEquity: 97000,
  });
  assert.strictEqual(r.measuredOn, 'equity');
  assert.strictEqual(r.headroom, 7000, 'silence must not buy the gentler answer');
});

// ── daily loss, in both units ──────────────────────────────────────────────

test('a percent daily loss resolves to dollars against the initial balance', () => {
  const r = fr.resolveDailyLoss({ pack: fxPack(), dayPnl: -3000 });
  assert.strictEqual(r.limit, 5000, '5% of 100,000');
  assert.strictEqual(r.limitPct, 5);
  assert.strictEqual(r.remaining, 2000);
  assert.strictEqual(r.hit, false);
  assert.strictEqual(r.failsAccount, true, 'a forex daily breach ends the ACCOUNT, unlike Apex');
});

test('an equity-measured daily loss counts floating P&L against the day', () => {
  const open = fr.resolveDailyLoss({ pack: fxPack(), dayPnl: -3000, openPnl: -2500 });
  assert.strictEqual(open.countedLoss, 5500);
  assert.strictEqual(open.hit, true, 'the open position has already breached the day');

  const closed = fr.resolveDailyLoss({
    pack: fxPack({ dailyLoss: { limitPct: 5, failsAccount: true, measuredOn: 'balance' } }),
    dayPnl: -3000, openPnl: -2500,
  });
  assert.strictEqual(closed.countedLoss, 3000, 'a balance-based firm ignores the float');
  assert.strictEqual(closed.hit, false);
});

test('the futures daily loss still behaves exactly as before', () => {
  const apex = fp.loadPack('apex-50k-eod-eval');
  const r = fr.resolveDailyLoss({ pack: apex, dayPnl: -1000 });
  assert.strictEqual(r.limit, 1000);
  assert.strictEqual(r.hit, true);
  assert.strictEqual(r.failsAccount, false, 'Apex ends the DAY; the account survives');
  assert.strictEqual(r.resetET, '18:00');
});

// ── the parallel that justifies the whole design ───────────────────────────

test('FTMO proves from the forex side what Take Profit Trader proves from futures', () => {
  // Same firm, two products, two mechanics — in BOTH worlds. This is why the
  // drawdown type is a per-PRODUCT field and never a per-firm one.
  const twoStep = fp.loadPack('ftmo-2step-100k');
  const oneStep = fp.loadPack('ftmo-1step-100k');
  assert.strictEqual(twoStep.drawdown.type, 'static');
  assert.strictEqual(oneStep.drawdown.type, 'end-of-day-trailing');
  assert.strictEqual(twoStep.firm, oneStep.firm);

  // And the difference is real money: after a $6,000 run the static floor has
  // stayed put while the trailing one has followed it all the way up.
  const nets = [6000];
  const a = fr.resolveDrawdown({ pack: twoStep, dailyNets: nets, liveBalance: 106000 });
  const b = fr.resolveDrawdown({ pack: oneStep, dailyNets: nets, liveBalance: 106000 });
  assert.strictEqual(a.floor, 90000);
  assert.strictEqual(b.floor, 96000);
  assert.strictEqual(a.headroom - b.headroom, 6000, 'the trailing product gave back every dollar of the run');
});

test('and the futures packs still compute exactly what they did before', () => {
  const apex = fp.loadPack('apex-50k-eod-eval');
  const r = fr.resolveDrawdown({ pack: apex, dailyNets: [400, -150, 900], liveBalance: 51150 });
  assert.strictEqual(r.category, 'futures');
  assert.strictEqual(r.floor, 49150);
  assert.strictEqual(r.amountPct, null, 'a futures pack carries no percentage');
  assert.strictEqual(r.amount, 2000);
});
