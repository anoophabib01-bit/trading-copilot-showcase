'use strict';
// N4c (2026-11-24, Anoop approved): a cloud desk keeps no rules of its own. Every card reads its rulebook from the
// server (desk_rules) on the 60 s poll; one set per account (no styles); the Rulebook screen shows the server rules
// read-only with a way to My rules. First hand-over (24 Nov): trades per session is a server rule too, so the screen
// edits nothing and the only desk-only field left is breakAfterLossOnly.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const U = require('../user-rulebook');

const STD = { dayStopUsd: 500, perTradeStopUsd: 100, tradesPerDay: 5, breakMinutes: 10, maxHoldMinutes: null, lossesInARow: 2, tradesPerSession: 3, breakAfterLossOnly: true };
const perCard = (cards) => ({ rulebook: { perCard: true }, rulebooks: Object.fromEntries(Object.entries(cards).map(([id, sr]) => [id, { rulebook: sr.rb || { loosenings: [] }, styleRules: sr.styles || {}, styleRulesPending: [] }])) });

test('one set per account: Scalper always mirrors Standard, even where scalperSame was false', () => {
  const view = { tradingMode: 'scalper', rulebook: { scalperSame: false }, styleRules: { standard: { dayStopUsd: 500 }, scalper: { dayStopUsd: 200 } } };
  const s = U.resolveCloudStyles(view, '2026-11-24');
  assert.equal(s.scalper.dayStopUsd, 500);
  assert.deepStrictEqual(s.scalper, s.standard);
});

test('the style-switch bug is gone: after switching to Scalper the server copy is already what the desk shows', () => {
  // Before N4c: scalperSame false, standard 500 / scalper 200, the server holds the standard flat; switching to Scalper
  // made the next poll write 500 into the scalper row. Now the flat of the style in force IS the standard row.
  const view = { tradingMode: 'scalper', rulebook: { scalperSame: false }, styleRules: { standard: { ...STD }, scalper: { ...STD, dayStopUsd: 200 } } };
  const server = U.flatRulebook({ ...view, tradingMode: 'standard' });
  const r = U.applyServerRulebook(view, server);
  assert.equal(r.changed, false, 'nothing to adopt, nothing overwritten');
});

test('the server copy lands in the Standard row, and its size cap becomes the desk size cap', () => {
  const view = { rulebook: { loosenings: [] }, styleRules: { standard: { dayStopUsd: 300 } } };
  const r = U.applyServerRulebook(view, { ...STD, dayStopUsd: 450, sizeCap: 0.5 });
  assert.equal(r.changed, true);
  assert.equal(r.view.styleRules.standard.dayStopUsd, 450);
  assert.equal(r.view.rulebook.sizeCap, 0.5, 'forex lots: a decimal cap');
  const off = U.applyServerRulebook(r.view, { ...STD, dayStopUsd: 450, sizeCap: null });
  assert.equal(off.changed, true);
  assert.equal('sizeCap' in off.view.rulebook, false, 'removed on the server -> removed on the desk');
  assert.equal(U.applyServerRulebook(off.view, { ...STD, dayStopUsd: 450 }).changed, false, 'a server row without the key leaves the desk cap alone');
});

test('every card adopts its own account\'s server rulebook; the active card is skipped right after a save', () => {
  const file = perCard({ c1: { styles: { standard: { dayStopUsd: 100 } } }, c2: { styles: { standard: { dayStopUsd: 100 } } }, c3: { styles: { standard: { dayStopUsd: 100 } } } });
  const slots = [{ id: 'c1', brokerAccount: 'APEX-1' }, { id: 'c2', brokerAccount: 'LFE-2' }, { id: 'c3', brokerAccount: 'NOROW' }, { id: 'c4', brokerAccount: 'APEX-1', retired: true }];
  const rows = [{ account: 'APEX-1', rulebook: { ...STD, dayStopUsd: 400 } }, { account: 'LFE-2', rulebook: { ...STD, dayStopUsd: 900 } }];
  const r = U.adoptServerRulebooks(file, slots, rows, null);
  assert.deepStrictEqual(r.changed, ['c1', 'c2']);
  assert.equal(r.file.rulebooks.c1.styleRules.standard.dayStopUsd, 400);
  assert.equal(r.file.rulebooks.c2.styleRules.standard.dayStopUsd, 900);
  assert.equal(r.file.rulebooks.c3.styleRules.standard.dayStopUsd, 100, 'a card whose account has no server row keeps what it had');
  assert.deepStrictEqual(U.adoptServerRulebooks(file, slots, rows, 'c1').changed, ['c2'], 'the active card, saved here under 90 s ago, is left alone');
  assert.deepStrictEqual(U.adoptServerRulebooks(r.file, slots, rows, null).changed, [], 'a second poll changes nothing');
});

test("R8: the web app's whole-rulebook save (no desk-only keys, nothing for losses in a row) adopts once, then settles; trades per session is the server's", () => {
  // Sim101's server rulebook on 24 Nov after a My rules save at 12:24:11 UTC. The desk logged "adopted for 1 card(s)" every minute.
  const file = perCard({ ntm101: { styles: { standard: { tradesPerSession: 3, lossesInARow: 0, breakAfterLossOnly: false } } } });
  const slots = [{ id: 'ntm101', brokerAccount: 'Sim101' }];
  const rows = [{ account: 'Sim101', rulebook: { sizeCap: 2, scratchUsd: 20, winsPerDay: 10, tradesPerDay: 10, perTradeStopUsd: 50 } }];
  const r = U.adoptServerRulebooks(file, slots, rows, null);
  assert.deepStrictEqual(r.changed, ['ntm101']);
  const flat = U.flatRulebook(U.toCardView(r.file, 'ntm101'));
  assert.deepStrictEqual([flat.tradesPerDay, flat.perTradeStopUsd, flat.tradesPerSession], [10, 50, null], 'the server rules; trades per session removed in My rules is removed on the desk too (first hand-over)');
  assert.equal(U.toCardView(r.file, 'ntm101').rulebook.sizeCap, 2);
  assert.deepStrictEqual(U.adoptServerRulebooks(r.file, slots, rows, null).changed, [], 'the next poll changes nothing (off = not set)');
  const back = U.adoptServerRulebooks(r.file, slots, [{ account: 'Sim101', rulebook: { ...rows[0].rulebook, tradesPerSession: 4 } }], null);
  assert.equal(U.flatRulebook(U.toCardView(back.file, 'ntm101')).tradesPerSession, 4, 'a server row that carries it sets it');
});

test('the desk sends only its desk-only fields; a cloud Rulebook save is reduced to them', () => {
  const view = { rulebook: {}, styleRules: { standard: { ...STD } } };
  assert.deepStrictEqual(U.deskOnlyRulebook(view), { breakAfterLossOnly: true }, 'trades per session is never sent back to the server');
  assert.deepStrictEqual(U.deskOnlyPayload({ standard: { dayStopUsd: 9999, tradesPerSession: 4, breakAfterLossOnly: false }, scalper: { dayStopUsd: 1 }, sizeCap: 9, scalperSame: false }),
    { standard: { breakAfterLossOnly: false } });
});

test('server wiring: push, poll, save and the screen flag', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(server, /mcpBridge\.saveRulebook\(account, userRulebook\.deskOnlyRulebook\(readRawRulesFile\(\)\),/);
  assert.match(server, /const r = userRulebook\.adoptServerRulebooks\(rulesFileNow\(\), cfg\.acctSlots, webRulesRows, skip\);/);
  assert.match(server, /const r = rulebookSaveNow\(CLOUD_DESK \? userRulebook\.deskOnlyPayload\(msg\.data\) : msg\.data\);/);
  assert.match(server, /out\.scalperSame = CLOUD_DESK;/);
});

test('the cloud Rulebook screen: every rule the server judges, with its unit, read-only; a link to My rules; nothing edited here', () => {
  const babel = require('../renderer/design/vendor/babel.min.js');
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-rulebook.jsx'), 'utf8');
  const el = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
  const ctx = { React: { createElement: el, useState: (v) => [v, () => {}], useEffect() {}, useReducer: (r, v) => [v, () => {}], Fragment: 'frag' }, window: {}, console };
  ctx.window = Object.assign(ctx, { window: ctx });
  vm.createContext(ctx);
  vm.runInContext(babel.transform(src, { presets: ['react'] }).code, ctx);
  const render = (rb) => {
    const all = []; (function walk(n) { if (!n || typeof n !== 'object') { if (n != null) all.push(String(n)); return; } all.push(n); (n.children || []).forEach(walk); })(ctx.RBCloudView({ rb, notify() {} }));
    const rows = {}; for (const n of all) if (n && n.props && n.props['data-rb-rule']) rows[n.props['data-rb-rule']] = n.children.filter((c) => c && c.type === 'b').map((b) => b.children.join(''))[0];
    return { all, rows, text: all.filter((x) => typeof x === 'string').join(' | ') };
  };
  const base = { cloud: true, sizeUnit: 'contracts', sizeCap: { value: 2 }, account: { name: 'Practice · Sim101' },
    styles: { standard: { fields: Object.entries({ ...STD, maxHoldMinutes: null }).map(([field, value]) => ({ field, value })) } } };
  // R8: Sim101's server rulebook on 24 Nov (My rules, 12:24:11 UTC), plus the step-5 rules to show every unit.
  const srv = { sizeCap: 2, scratchUsd: 20, winsPerDay: 10, tradesPerDay: 10, perTradeStopUsd: 50, breakMinutes: 15, maxHoldMinutes: 30, lossesInARow: 3,
    ratchet: 1, lossToWinMax: 1.5, scratchesPerDay: 4, givebackPct: 40, givebackFromUsd: 200, tradesPerSession: 3 };
  const r = render({ ...base, serverRules: srv });
  assert.deepStrictEqual(r.rows, {
    dayStopUsd: 'not set', perTradeStopUsd: '$50', tradesPerDay: '10 trades', tradesPerSession: '3 trades', breakMinutes: '15 min', lossesInARow: '3 losses', maxHoldMinutes: '30 min',
    scratchUsd: '$20', sizeCap: '2 contracts', ratchet: 'on', winsPerDay: '10 wins', lossToWinMax: '1.5×', scratchesPerDay: '4 trades', givebackPct: '40%', givebackFromUsd: '$200' },
  'all fifteen server rules, always listed, each with its unit');
  assert.ok(r.text.includes('Money rules are in dollars, not ticks or pips.'));
  assert.equal(render({ ...base, sizeUnit: 'lots', serverRules: { sizeCap: 0.5 } }).rows.sizeCap, '0.5 lots', 'lots on a forex desk');
  assert.equal(render({ ...base, serverRules: {} }).rows.perTradeStopUsd, 'not set', 'no server rules: every rule not set (off)');
  const before = render(base).rows; // before the first desk_rules read: the desk's own copy
  assert.deepStrictEqual([before.dayStopUsd, before.lossesInARow, before.sizeCap, before.winsPerDay], ['$500', '2 losses', '2 contracts', 'not set']);
  for (const s of ['Your rules', 'Practice · Sim101', 'Change them in My rules', 'Trades per session (Asia, London, New York)']) assert.ok(r.text.includes(s), 'shows: ' + s);
  assert.ok(!r.text.includes('On this desk only'), 'first hand-over: no rule is edited on the desk');
  assert.ok(!r.text.includes('Break only after a loss'), 'gone: the harness always breaks only after a loss');
  const link = r.all.find((n) => n && n.type === 'a');
  assert.deepStrictEqual([link.props.href, link.props.target], ['https://www.payoutpartner.co/app/?rules=#rules', '_top']);
  // 30 Nov: the link names the account (its broker name, not the card label) so My rules opens on THIS account.
  const named = render({ ...base, brokerAccount: 'Sim101', serverRules: srv }).all.find((n) => n && n.type === 'a');
  assert.equal(named.props.href, 'https://www.payoutpartner.co/app/?rules=Sim101#rules');
  const inputs = r.all.filter((n) => n && n.type === 'input');
  assert.deepStrictEqual(inputs.map((i) => Object.keys(i.props).find((k) => k.startsWith('data-'))), [], 'nothing is editable here');
  assert.ok(!src.slice(src.indexOf('function RBCloudView'), src.indexOf('function PPRulebookLive')).includes('saveRulebook'), 'the cloud screen saves nothing');
  assert.ok(src.includes('if(rb.cloud)return <RBCloudView '), 'a cloud desk opens this screen; the owner app keeps its own');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes('out.serverRules = webRulesRows.length || webRulesAccount ?'), 'the rulebook message carries the server rules');
  assert.ok(server.includes("if (CLOUD_DESK && !rbSent && JSON.stringify(webRulesRows) !== rowsBefore) broadcast({ type: 'rulebook', data: buildRulebookNow() });"), 'a server-only change reaches an open Rulebook');
});
