'use strict';
// Card names follow the desk's platform (2026-11-21, Anoop: "why can't that be done by default ... so that the new
// user using both desk does not get confused"). Two parts:
//   1. Sync names a MetaTrader 5 card after the firm or broker in its server name, else after the platform.
//   2. A card whose name is EXACTLY what Sync generated, but for the other platform, is renamed to what Sync would
//      generate now. A name the trader typed is never touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const ns = require('../nt-sync');

// Made-up account numbers only.
test('labelOf: futures firms as before, MT5 firms from the server, any other MT5 server by its broker name', () => {
  assert.equal(ns.labelOf('TDFYG50100000001'), 'Tradeify');
  assert.equal(ns.labelOf('1000000001@FTMO-Demo'), 'FTMO');
  assert.equal(ns.labelOf('2000000002@ICMarketsSC-Demo'), 'ICMarketsSC');
  assert.equal(ns.labelOf('3000000003@Pepperstone-Live02'), 'Pepperstone');
  assert.equal(ns.labelOf('4000000004@SomeBroker-Server'), 'SomeBroker');
  assert.equal(ns.labelOf('DEMO0000003'), null); // an unknown futures account has no label: the platform name is used
  assert.equal(ns.labelOf(''), null);
});

test('Sync names an MT5 card after its broker when no prop firm is known', () => {
  const p = ns.proposeCards({ ntAccounts: [{ name: '2000000002@ICMarketsSC-Demo', connection: 'Connected', net_liquidation: 100000 }], slots: [], products: [] });
  assert.equal(p[0].name, 'ICMarketsSC 100K · …0002');
  assert.equal(p[0].firm, null); // the firm (which picks the rules product) stays a prop firm only
});

test('fixGeneratedNames renames a Sync-made card that names the wrong platform (both last-4 forms)', () => {
  const slots = [
    { id: 'a', name: 'NinjaTrader 100K · …Demo', size: '100k', brokerAccount: '1000000001@FTMO-Demo' }, // old last-4 (before the @ split)
    { id: 'b', name: 'NinjaTrader 100K · …0002', size: '100k', brokerAccount: '2000000002@ICMarketsSC-Demo' },
  ];
  assert.deepEqual(ns.fixGeneratedNames(slots, 'MetaTrader 5'), [
    { id: 'a', from: 'NinjaTrader 100K · …Demo', to: 'FTMO 100K · …0001' },
    { id: 'b', from: 'NinjaTrader 100K · …0002', to: 'ICMarketsSC 100K · …0002' },
  ]);
});

test('fixGeneratedNames never touches a name the trader typed, a right name, or a card with no account', () => {
  const slots = [
    { id: 'c', name: 'My FTMO challenge', size: '100k', brokerAccount: '1000000001@FTMO-Demo' },
    { id: 'd', name: 'MetaTrader 5 100K · …0001', size: '100k', brokerAccount: '1000000001@FTMO-Demo' },
    { id: 'e', name: 'NinjaTrader 100K · …0009', size: '100k', brokerAccount: '1000000001@FTMO-Demo' }, // last-4 is not this account's
    { id: 'f', name: 'NinjaTrader 100K · …Demo', size: '100k' },
    { id: 'g', name: 'NinjaTrader 100K · …Demo', size: '100k', brokerAccount: '1000000001@FTMO-Demo', retired: true },
    { id: 'h', name: 'NinjaTrader 100K · …Demo extra', size: '100k', brokerAccount: '1000000001@FTMO-Demo' },
  ];
  assert.deepEqual(ns.fixGeneratedNames(slots, 'MetaTrader 5'), []);
});

test('fixGeneratedNames on a futures desk: a MetaTrader-named futures card becomes its firm, NinjaTrader cards stay', () => {
  const slots = [
    { id: 'i', name: 'MetaTrader 5 50K · …0001', size: '50k', brokerAccount: 'TDFYG50100000001' },
    { id: 'j', name: 'NinjaTrader 50K · …0003', size: '50k', brokerAccount: 'DEMO0000003' },
  ];
  assert.deepEqual(ns.fixGeneratedNames(slots, 'NinjaTrader'), [{ id: 'i', from: 'MetaTrader 5 50K · …0001', to: 'Tradeify 50K · …0001' }]);
});

test('fixGeneratedNames tolerates junk input', () => {
  assert.deepEqual(ns.fixGeneratedNames(null, 'MetaTrader 5'), []);
  assert.deepEqual(ns.fixGeneratedNames([null, {}, { id: 'x' }], 'MetaTrader 5'), []);
});

// 2026-11-24 (Anoop, SERIOUS 2026-11-19): the futures desk says "NinjaTrader 8". A card Sync named with the old word is
// renamed to the new one; a name already saying "NinjaTrader 8", or one the trader typed, is left alone.
test('fixGeneratedNames on a futures desk: "NinjaTrader 50K · …0003" becomes "NinjaTrader 8 50K · …0003"', () => {
  const slots = [
    { id: 'k', name: 'NinjaTrader 50K · …0003', size: '50k', brokerAccount: 'DEMO0000003' },
    { id: 'm', name: 'NinjaTrader 8 50K · …0004', size: '50k', brokerAccount: 'DEMO0000004' },
    { id: 'n', name: 'My NinjaTrader 50K', size: '50k', brokerAccount: 'DEMO0000005' },
  ];
  assert.deepEqual(ns.fixGeneratedNames(slots, 'NinjaTrader 8'), [{ id: 'k', from: 'NinjaTrader 50K · …0003', to: 'NinjaTrader 8 50K · …0003' }]);
});
