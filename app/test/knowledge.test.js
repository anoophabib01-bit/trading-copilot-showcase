'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const k = require('../knowledge');

test('every fact and trap names a source and the files carry a checked-on date', () => {
  for (const f of k.allFacts()) {
    assert.match(f.source, /^https:\/\//, f.topic);
    assert.match(f.checkedOn, /^\d{4}-\d{2}-\d{2}$/, f.topic);
  }
});

test('a payout question on a 25K gets the 25K numbers and the source', () => {
  const a = k.answer('what do I need for a payout?', { accountSize: 25000 });
  assert.match(a, /\$100/);
  assert.match(a, /\$1,000/);
  assert.match(a, /5 separate days/);
  assert.match(a, /lucidtrading\.com/);
});

test('a consistency question also warns about the big-day trap', () => {
  const a = k.answer('how does the consistency rule work', { accountSize: 25000 });
  assert.match(a, /40%/);
  assert.match(a, /One big day/);
});

test('drawdown on a 25K says where it locks', () => {
  const a = k.answer('when does my drawdown lock?', { accountSize: 25000 });
  assert.match(a, /\$26,100/);
  assert.match(a, /\$25,100/);
});

test('funded size on a 50K lists the scaling steps', () => {
  const a = k.answer('what size can I trade when funded?', { accountSize: 50000 });
  assert.match(a, /20 micros/);
  assert.match(a, /\$2,000/);
  assert.match(a, /40 micros/);
});

test('a tick question answers for the contract named', () => {
  assert.match(k.answer('what is an MNQ tick worth?', {}), /0\.25.*\$0\.50.*\$2 a point/);
  assert.match(k.answer('MGC point value', {}), /0\.1.*\$1\.00.*\$10 a point/);
});

test('a question it has no fact for returns null so other answers can try', () => {
  assert.equal(k.answer('how is my day going', { accountSize: 25000 }), null);
  assert.equal(k.answer('should I buy here', {}), null);
});

test('an unknown account size still answers, without made-up numbers', () => {
  const a = k.answer('payout rules', { accountSize: 75000 });
  assert.match(a, /5 separate days/);
  assert.doesNotMatch(a, /Your 75K/);
});

test('the Rulebook list has one line per topic for the account', () => {
  const list = k.factsFor(25000);
  assert.ok(list.length >= 5);
  assert.ok(list.every((f) => f.text && f.source));
});

test('firm rules are not given for an account at another firm, but contract facts are', () => {
  assert.equal(k.answer('payout rules', { firm: 'Topstep', accountSize: 50000 }), null);
  assert.match(k.answer('MNQ tick value', { firm: 'Topstep' }), /\$0\.50/);
});
