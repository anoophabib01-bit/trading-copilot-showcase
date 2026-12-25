'use strict';
// Anoop 2026-11-20: rules filled once must not look gone. A card with no rules of its own is offered the rules of the
// card he filled (one click), and each trading day one chat card shows today's rules with Keep / Change.
const test = require('node:test');
const assert = require('node:assert/strict');
const rc = require('../rulebook-carry.js');
const ur = require('../user-rulebook.js');

// The test desk's real shape on 2026-11-20: rules filled on s1, s4 active and empty.
const file = () => ({
  windowRule: 'warn',
  rulebook: { perCard: true },
  rulebooks: {
    default: { rulebook: { scalperSame: true, loosenings: [] }, styleRules: {}, styleRulesPending: [] },
    s4: { rulebook: { scalperSame: true, loosenings: [], seenAt: 1795085524016 }, styleRules: {}, styleRulesPending: [] },
    s1: {
      rulebook: { scalperSame: true, loosenings: [{ at: 1, field: 'sizeCap' }], sizeCap: 3, giveback: { armAtProfit: 1000, retracePct: 25 }, seenAt: 1795088195467 },
      styleRules: { standard: { tradesPerSession: 5, tradesPerDay: 10, dayStopUsd: 500, perTradeStopUsd: 200, breakMinutes: 10, maxHoldMinutes: 480, lossesInARow: 3 } },
      styleRulesPending: [],
    },
  },
});
const cards = [{ id: 's1', name: 'liucid 25' }, { id: 's3', name: 'Tradify03' }, { id: 's4', name: 'paper' }];

test('a card is filled when the trader set any rule on it', () => {
  const f = file();
  assert.equal(rc.cardIsFilled(f.rulebooks.s1), true);
  assert.equal(rc.cardIsFilled(f.rulebooks.s4), false);
  assert.equal(rc.cardIsFilled(undefined), false);
  assert.equal(rc.cardIsFilled({ rulebook: { sizeCap: 2 } }), true);
  assert.equal(rc.cardIsFilled({ styleRules: { standard: { dayStopUsd: null } } }), false);
});

test('an empty card is offered the filled card\'s rules, by name', () => {
  assert.deepEqual(rc.copyOffer(file(), 's4', cards), { from: 's1', name: 'liucid 25' });
});

test('no offer for a card that has rules, one that said no, or when no card has rules', () => {
  assert.equal(rc.copyOffer(file(), 's1', cards), null);
  assert.equal(rc.copyOffer(rc.declineCopy(file(), 's4'), 's4', cards), null);
  const none = file(); delete none.rulebooks.s1;
  assert.equal(rc.copyOffer(none, 's4', cards), null);
});

test('a card that is no longer on the desk is not offered as the source', () => {
  assert.equal(rc.copyOffer(file(), 's4', cards.filter((c) => c.id !== 's1')), null);
});

test('with two filled cards, the one saved most recently is offered', () => {
  const f = file();
  f.rulebooks.s3 = { rulebook: { scalperSame: true, loosenings: [], sizeCap: 1, savedAt: 1795999999999 }, styleRules: {}, styleRulesPending: [] };
  assert.deepEqual(rc.copyOffer(f, 's4', cards), { from: 's3', name: 'Tradify03' });
});

test('copying fills the empty card and leaves the source as it was', () => {
  const before = file();
  const r = rc.copyCardRules(before, 's1', 's4', 1796000000000);
  assert.equal(r.changed, true);
  const to = r.file.rulebooks.s4;
  assert.deepEqual(to.styleRules, before.rulebooks.s1.styleRules);
  assert.equal(to.rulebook.sizeCap, 3);
  assert.deepEqual(to.rulebook.giveback, { armAtProfit: 1000, retracePct: 25 });
  assert.equal(to.rulebook.copiedFrom, 's1');
  assert.equal(to.rulebook.seenAt, 1795085524016); // its own first-open mark is kept
  assert.deepEqual(to.rulebook.loosenings, []);    // the source's loosening history is not copied
  assert.deepEqual(r.file.rulebooks.s1, before.rulebooks.s1);
  assert.equal(r.file.windowRule, 'warn');
  // and the card now reads as filled through the desk's own view
  assert.equal(ur.toCardView(r.file, 's4').styleRules.standard.dayStopUsd, 500);
});

test('copying never overwrites a card that already has rules', () => {
  const f = file();
  f.rulebooks.s4.rulebook.sizeCap = 1;
  const r = rc.copyCardRules(f, 's1', 's4', 1);
  assert.equal(r.changed, false);
  assert.equal(r.file.rulebooks.s4.rulebook.sizeCap, 1);
});

test('copying from a card with no rules, or onto itself, changes nothing', () => {
  assert.equal(rc.copyCardRules(file(), 's4', 's3', 1).changed, false);
  assert.equal(rc.copyCardRules(file(), 's1', 's1', 1).changed, false);
});

test('copying to a card that has no entry yet creates it', () => {
  const r = rc.copyCardRules(file(), 's1', 's3', 5);
  assert.equal(r.changed, true);
  assert.equal(r.file.rulebooks.s3.rulebook.sizeCap, 3);
  assert.equal(r.file.rulebooks.s3.rulebook.seenAt, 5);
});

test('a legacy single-rulebook file has no cards to copy between', () => {
  const legacy = { rulebook: { sizeCap: 2 }, styleRules: {} };
  assert.equal(rc.copyOffer(legacy, 's4', cards), null);
  assert.equal(rc.copyCardRules(legacy, 's1', 's4', 1).changed, false);
});

// ── The daily check ──
const view = (rb) => ({ rulebook: Object.assign({ scalperSame: true, loosenings: [] }, rb) });

test('the daily check is asked once per trading day per card', () => {
  assert.equal(rc.dailyDue(view({}), '2026-11-20'), true);
  const asked = rc.markAsked(view({}), '2026-11-20');
  assert.equal(rc.dailyDue(asked, '2026-11-20'), false);
  assert.equal(rc.dailyDue(asked, '2026-11-21'), true);
});

test('marking it asked keeps everything else on the card', () => {
  const v = view({ sizeCap: 3, seenAt: 9 });
  v.styleRules = { standard: { dayStopUsd: 500 } };
  const m = rc.markAsked(v, '2026-11-20');
  assert.deepEqual([m.rulebook.sizeCap, m.rulebook.seenAt, m.rulebook.askedDay], [3, 9, '2026-11-20']);
  assert.deepEqual(m.styleRules, v.styleRules);
  assert.equal(v.rulebook.askedDay, undefined); // the input is not changed
});

// The rulebook as buildRulebookNow sends it to the page.
const page = {
  activeStyle: 'standard',
  account: { id: 's1', name: 'liucid 25' },
  sizeUnit: 'contracts',
  sizeCap: { value: 3 }, giveback: { value: { armAtProfit: 1000, retracePct: 25 } },
  styles: { standard: { fields: [
    { field: 'tradesPerSession', label: 'Trades per session', unit: 'trades', value: 5 },
    { field: 'dayStopUsd', label: 'Day stop', unit: 'usd', value: 500 },
    { field: 'breakMinutes', label: 'Break after a trade', unit: 'minutes', value: 10 },
    { field: 'breakAfterLossOnly', label: 'Break only after a loss', unit: 'bool', value: false },
    { field: 'perTradeStopUsd', label: 'Per-trade stop', unit: 'usd', value: null },
    { field: 'lossesInARow', label: 'Stop after losses in a row', unit: 'count', value: 3 },
  ] } },
};

test('the summary names every rule that is set, in plain words, and skips the rest', () => {
  assert.equal(rc.rulesSummary(page),
    'max size 3 contracts · give back 25% after $1,000 up · trades per session 5 · day stop $500 · break after a trade 10 min · stop after losses in a row 3');
});

test('the summary is empty when nothing is set', () => {
  assert.equal(rc.rulesSummary({ styles: { standard: { fields: [{ field: 'dayStopUsd', unit: 'usd', value: null, label: 'Day stop' }] } }, activeStyle: 'standard' }), '');
});

test('the daily card: today\'s rules with Keep and Change', () => {
  const c = rc.dailyCard(page, null, '2026-11-20');
  assert.match(c.title, /^Today's rules for liucid 25: max size 3 contracts/);
  assert.deepEqual(c.buttons.map((b) => b.act), ['rulebook-keep', 'rulebook-open']);
  assert.equal(c.id, 'rulebook-daily-s1-2026-11-20');
});

test('the daily card on an empty card offers the other card\'s rules instead', () => {
  const empty = { activeStyle: 'standard', account: { id: 's4', name: 'paper' }, styles: { standard: { fields: [] } } };
  const c = rc.dailyCard(empty, { from: 's1', name: 'liucid 25' }, '2026-11-20');
  assert.match(c.title, /paper has no rules yet\. Use the same rules as liucid 25\?/);
  assert.deepEqual(c.buttons.map((b) => [b.act, b.from || null]), [['rulebook-copy', 's1'], ['rulebook-open', null]]);
});

test('no daily card on an empty card with nothing to offer', () => {
  const empty = { activeStyle: 'standard', account: { id: 's4', name: 'paper' }, styles: { standard: { fields: [] } } };
  assert.equal(rc.dailyCard(empty, null, '2026-11-20'), null);
});
