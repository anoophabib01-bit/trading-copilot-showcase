'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fundedGoal } = require('../core/funded-goal.js');

test('LucidFlex: the recorded payout rule for the size, with its source', () => {
  const g = fundedGoal({ firm: 'Lucid Trading', start: 25000, generalTarget: 26100 });
  assert.deepEqual([g.source, g.days, g.minDay, g.payoutMax, g.target], ['firm', 5, 100, 1000, null]);
  assert.match(g.text, /^5 trading days of at least \$100 profit each; then you can withdraw up to 50% of profit, at most \$1,000/);
  assert.match(g.ref, /lucidtrading\.com/);
});

test('another firm uses the general funded target and says it is not the firm rule', () => {
  const g = fundedGoal({ firm: 'Tradeify', start: 50000, generalTarget: 52000 });
  assert.deepEqual([g.source, g.target], ['general', 52000]);
  assert.match(g.text, /^Reach \$52,000\. This is the app's general funded target: Tradeify's own payout rules are not recorded/);
});

test('a Lucid size the app has no record of falls back too, never a guessed number', () => {
  assert.equal(fundedGoal({ firm: 'Lucid Trading', start: 75000, generalTarget: null }).source, 'general');
});

test('no firm and no target still answers in plain words', () => {
  const g = fundedGoal({ start: 50000 });
  assert.equal(g.target, null);
  assert.match(g.text, /your firm's own payout rules are not recorded/);
});
