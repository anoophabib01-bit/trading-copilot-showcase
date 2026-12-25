// node --test test/lots-exact.test.js
// Forex desk F2 Task 3: lots are kept to 0.01 (0.01 stays 0.01, 0.1 stays 0.1, never 0). Futures sizes stay whole
// contracts with today's messages. The forex desk is read-only (design §2.7), so its order routes refuse up front
// instead of learning to accept fractional sizes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pe = require('../position-events');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fnBody = (name) => { const at = SRC.indexOf(name); return SRC.slice(at, SRC.indexOf('\n}', at) + 2); };

// Regression pin (passes before F2: the spike's "x0" was a truncated log line, the parser keeps 0.1).
test('an adapter position row keeps its lot size exactly', () => {
  for (const lots of [0.01, 0.02, 0.1, 1.25]) {
    const row = { Symbol: 'EURUSD#584880898', Side: 'Buy', Qty: String(lots), 'Avg Fill Price': '1.10173' };
    const [ev] = pe.diffPositions([], [row]);
    assert.equal(ev.qty, lots, String(lots));
  }
});

test('the classic page reads a typed size with decimals, never parseInt', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /parseInt\(sizeEl\.value/);
  // 2026-11-20: the trade-ticket card's size box left with the order code; the guardrail log box remains.
  assert.equal((app.match(/window\.SizeWords\.parseSize\(sizeEl\.value\)/g) || []).length, 1);
});

test('the classic-page size input takes min and step from the profile', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /<input id="gr-size" class="gr-in" type="number" min="' \+ window\.SizeWords\.sizeStep\(\) \+ '" step="' \+ window\.SizeWords\.sizeStep\(\) \+ '" placeholder="size">/);
});
