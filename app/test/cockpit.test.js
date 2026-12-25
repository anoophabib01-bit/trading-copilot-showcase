'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cockpitView } = require('../renderer/design/ui_kits/payoutpartner/cockpit.js');

const short4 = { side: 'SHORT', size: 4, symbol: 'MNQZ6', entry: 28296.5, price: 28295.25, stop: null, target: null, holdSec: 115, dayStopRoom: 400, sizeCap: 4 };

test('open P&L and points come from entry and live price at the instrument point value', () => {
  const v = cockpitView(short4);
  assert.equal(v.pts, 1.25);
  assert.equal(v.pnl, 10); // 1.25 pts x $2 x 4
  assert.equal(v.pnlKnown, true);
});

test('with no stop the risk is unlimited and the ruler shows where the day stop is hit', () => {
  const v = cockpitView(short4);
  assert.equal(v.riskUsd, null);
  assert.equal(v.noStop, true);
  assert.equal(v.ruler.stopKind, 'day');
  assert.equal(v.ruler.stop, 28346.5); // $400 / ($2 x 4) = 50 pts above a short entry
  assert.equal(v.tone, 'red');
});

test('with a stop: dollars at risk, a 2R target when none is set, and the price placed on the ruler', () => {
  const v = cockpitView({ ...short4, stop: 28306.5 });
  assert.equal(v.riskUsd, 80); // 10 pts x $2 x 4
  assert.equal(v.ruler.stopKind, 'stop');
  assert.equal(v.ruler.target, 28276.5);
  assert.equal(v.ruler.targetKind, '2R');
  assert.ok(v.ruler.at.price > v.ruler.at.entry, 'a short in profit sits toward the target');
  assert.equal(v.roomIfStopped, 320);
  assert.equal(v.tone, 'calm');
});

test('the 5-minute Pattern 5 ring turns amber at 5 minutes while the trade is red', () => {
  const early = cockpitView({ ...short4, stop: 28306.5, price: 28300, holdSec: 120 });
  assert.equal(early.ring.stage, 'early');
  const late = cockpitView({ ...short4, stop: 28306.5, price: 28300, holdSec: 320 });
  assert.equal(late.ring.stage, 'late');
  assert.equal(late.tone, 'amber');
  const green = cockpitView({ ...short4, stop: 28306.5, price: 28290, holdSec: 320 });
  assert.equal(green.ring.stage, 'working');
});

test('over the size cap is red; a price that is not read yet leaves P&L to the feed figure', () => {
  assert.equal(cockpitView({ ...short4, stop: 28306.5, size: 6 }).overCap, true);
  assert.equal(cockpitView({ ...short4, stop: 28306.5, size: 6 }).tone, 'red');
  const v = cockpitView({ ...short4, stop: 28306.5, price: null, openPnl: -12 });
  assert.equal(v.pnl, -12);
  assert.equal(v.pts, null);
});

test('a stop that risks more than your per-trade stop is flagged amber', () => {
  const v = cockpitView({ ...short4, stop: 28356.5, perTradeStop: 300 }); // 60 pts x $2 x 4 = $480
  assert.equal(v.riskUsd, 480);
  assert.equal(v.overRisk, true);
  assert.equal(v.tone, 'amber');
  assert.equal(cockpitView({ ...short4, stop: 28306.5, perTradeStop: 300 }).overRisk, false);
});
