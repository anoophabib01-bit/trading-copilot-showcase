'use strict';
// X34 (2026-11-19): measured on Anoop's two live desks — the size guard shouted "YOUR SIZE IS NOT PROTECTED"
// for the first 8 minutes (futures) and 22 minutes (forex) of a session, then recovered on its own. It was the
// bridge still coming up, not a guard that had lost the account. A cloud desk sleeps and wakes, so every customer
// would meet that alarm on waking. Until the FIRST read of a session lands (and only for a short grace) the desk
// says it is starting up; after that the real alarm stands.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const fnText = SRC.match(/function oversizeStartingUp\(live\) \{[\s\S]*?\n\}/)[0];
const GRACE = Number(SRC.match(/const OVERSIZE_STARTUP_GRACE_MS = ([^;]+);/)[1].split('*').reduce((a, b) => a * Number(b.trim()), 1));

// The function reads one module-level object, so give it one.
function build(watchStartedAt) {
  return new Function('oversizeWatch', 'OVERSIZE_STARTUP_GRACE_MS', fnText + '\nreturn oversizeStartingUp;')
    ({ watchStartedAt }, GRACE);
}

test('the grace is minutes, not hours — a desk that never reads is still reported', () => {
  assert.ok(GRACE >= 60 * 1000 && GRACE <= 10 * 60 * 1000, 'grace was ' + GRACE + 'ms');
});

test('no read yet, just started: starting up', () => {
  assert.equal(build(Date.now())({ neverRead: true }), true);
});

test('no read yet, long past the grace: the real alarm, not "starting up"', () => {
  assert.equal(build(Date.now() - GRACE - 1000)({ neverRead: true }), false);
});

test('a read HAS landed and the account went unreadable later: a real failure, never "starting up"', () => {
  assert.equal(build(Date.now())({ neverRead: false, blind: true }), false);
});

test('no watch start recorded: never claims to be starting up', () => {
  assert.equal(build(0)({ neverRead: true }), false);
});

test('the quiet startup line replaces the alarm, and the alarm still exists for the real case', () => {
  assert.match(SRC, /guard-starting-up/);
  assert.match(SRC, /\[oversize\] starting up — waiting for the first positions read/);
  assert.match(SRC, /SIZE GUARD IS NOT PROTECTING YOU/); // still there for a real loss of sight
});
