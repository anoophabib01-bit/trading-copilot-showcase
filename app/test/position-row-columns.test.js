'use strict';
// ── two parsers, one table, different answers ───────────────────────────────
//
// FOUND LIVE 2026-10-02, with a 3-lot short open and visible in TradingView.
//
// Anoop: "the app says flat while I can see the position open." It did. The
// positions table read fine — the live-feed self-test reported all three tables
// readable — and the size guard correctly saw 3 contracts. But IN TRADE said
// "no position is open" for the entire life of the position.
//
// THE CAUSE, in one field. position-events.js read `row.Qty` literally. A
// TradingView PAPER account renders that column as "Quantity". So every row
// parsed as qty 0, indexBySymbol dropped it as flat, and diffPositions emitted
// NOTHING — no 'opened', no 'closed', no 'scaled' — for every position on that
// account, forever. Not a wrong event: no events at all.
//
// What made it survive so long: it is silent and it is partial. The guards ride
// oversize-guard.js, which was already immune because it matches a LIST of header
// spellings case-insensitively — its own comment says that is deliberate, "so a
// header capitalisation change cannot disarm it". So the size cap kept working
// while everything built on position EVENTS was dead: IN TRADE, the session log's
// entry/exit rows, and the trade_closed battery trigger.
//
// The fix is not a second spelling. It is ONE reader, imported — because two
// parsers of one table is exactly how they come to disagree, and the next broker
// or panel version will rename something else.

const { test } = require('node:test');
const assert = require('node:assert');
const pe = require('../position-events.js');
const og = require('../oversize-guard.js');

/** The row the live server actually returned, verbatim, on 2026-10-02 17:37 UTC. */
const LIVE_ROW = {
  Symbol: 'CME_MINI:MNQ1!',
  Side: 'Short',
  Quantity: '3',
  'Avg fill price': '31,019.50',
  'Take profit': '',
  'Stop loss': '',
  'Last price': '31,030.50',
  'Unrealized PnL': '−66.00USD',
  'Unrealized PnL %': '−0.04%',
  'Trade value': '186,117.00USD',
  Leverage: '20x',
  Margin: '9,302.55USD',
  'Expiration date': '',
};

test('THE LIVE ROW: a position opening is seen', () => {
  const ev = pe.diffPositions([], [LIVE_ROW]);
  assert.deepStrictEqual(ev, [{
    kind: 'opened', symbol: 'CME_MINI:MNQ1!', side: 'short', qty: 3, prevQty: 0,
  }], 'this exact row produced [] before the fix, so IN TRADE never started');
});

test('THE LIVE ROW: its closing is seen too', () => {
  // Worse than the missed open: a close that is never emitted means the position
  // is never marked finished, so the day record misses the exit and the
  // trade_closed battery trigger can never fire.
  const ev = pe.diffPositions([LIVE_ROW], []);
  assert.strictEqual(ev.length, 1);
  assert.strictEqual(ev[0].kind, 'closed');
  assert.strictEqual(ev[0].prevQty, 3);
});

test('the two readers of this table agree about the same row', () => {
  // The assertion that actually prevents a repeat. One table, one answer — not
  // "both happen to handle Quantity today".
  const net = og.netPosition([LIVE_ROW]);
  const [ev] = pe.diffPositions([], [LIVE_ROW]);
  assert.strictEqual(net.size, ev.qty, 'size must match: guard ' + net.size + ' vs events ' + ev.qty);
  assert.strictEqual(net.symbol, ev.symbol);
  assert.strictEqual(net.side.toLowerCase(), ev.side);
});

test('position-events uses the guard\'s reader rather than its own', () => {
  // Shared by construction, not by coincidence. A private copy would drift the
  // moment one of them learned a new spelling.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'position-events.js'), 'utf8');
  assert.match(src, /require\('\.\/oversize-guard'\)/, 'it must import the shared reader');
  // Comments stripped: the fix documents the bug by quoting the literal it
  // removed, and a test that reads prose as code fails on its own explanation.
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.ok(!/row\.Qty\b/.test(code), 'no literal row.Qty may remain — that was the bug');
  assert.ok(!/row\.Symbol\b/.test(code), 'nor a literal row.Symbol, for the same reason');
  assert.strictEqual(typeof og.pickField, 'function', 'the guard must export it');
});

test('every spelling either table has used still parses', () => {
  // Qty is the live broker's header; Quantity is the paper account's. Both have
  // been seen on real accounts, so both must work — a fix that swapped one for
  // the other would simply move the outage.
  const cases = [
    ['Qty', { Symbol: 'MNQZ6', Side: 'Buy', Qty: '2' }, 2, 'buy'],
    ['Quantity', { Symbol: 'MNQZ6', Side: 'Sell', Quantity: '5' }, 5, 'sell'],
    ['lower-case headers', { symbol: 'MNQZ6', side: 'Short', quantity: '4' }, 4, 'short'],
    ['Size', { Symbol: 'MNQZ6', Side: 'Long', Size: '1' }, 1, 'long'],
    ['thousands separator', { Symbol: 'MNQZ6', Side: 'Buy', Quantity: '1,000' }, 1000, 'buy'],
    ['negative short', { Symbol: 'MNQZ6', Side: 'Sell', Quantity: '-3' }, 3, 'sell'],
  ];
  for (const [label, row, qty, side] of cases) {
    const [ev] = pe.diffPositions([], [row]);
    assert.ok(ev, label + ': produced no event at all');
    assert.strictEqual(ev.qty, qty, label + ': wrong qty');
    assert.strictEqual(ev.side, side, label + ': wrong side');
  }
});

test('a row with nothing usable is still dropped, not guessed at', () => {
  // The tolerance must not become credulity. A row the app cannot read is a row
  // it must not act on — under-counting fails toward doing nothing, which is the
  // safe direction, and is the same rule netPosition states for itself.
  for (const row of [null, {}, { Side: 'Buy', Quantity: '2' }, 'nonsense', 42]) {
    assert.deepStrictEqual(pe.diffPositions([], [row]), [],
      'a row with no symbol must produce no event: ' + JSON.stringify(row));
  }
  // A symbol with an unreadable quantity reads as zero, which indexBySymbol drops
  // — deliberately, because inventing a size is worse than seeing none.
  assert.deepStrictEqual(pe.diffPositions([], [{ Symbol: 'MNQZ6', Side: 'Buy', Quantity: 'n/a' }]), []);
});

test('scaling and flipping survive the change', () => {
  const at = (q, side) => ({ Symbol: 'CME_MINI:MNQ1!', Side: side || 'Short', Quantity: String(q) });
  const scaled = pe.diffPositions([at(3)], [at(6)]);
  assert.strictEqual(scaled[0].kind, 'scaled');
  assert.strictEqual(scaled[0].qty, 6);
  assert.strictEqual(scaled[0].prevQty, 3);

  const flipped = pe.diffPositions([at(3, 'Short')], [at(3, 'Long')]);
  assert.strictEqual(flipped[0].kind, 'flipped');
  assert.strictEqual(flipped[0].side, 'long');
});

test('a null baseline still emits nothing — a restart must not replay the open', () => {
  // The property the self-heal depends on, re-asserted because this fix touched
  // the same path: null means "first read, no baseline", and emitting an 'opened'
  // there would replay an existing position as a fresh entry on every restart.
  assert.deepStrictEqual(pe.diffPositions(null, [LIVE_ROW]), []);
  assert.deepStrictEqual(pe.diffPositions(undefined, [LIVE_ROW]), []);
  // An EMPTY ARRAY is different and must emit: that is exactly what IN TRADE's
  // self-heal passes to ask "what is open right now".
  assert.strictEqual(pe.diffPositions([], [LIVE_ROW]).length, 1,
    'the self-heal diffs against [] and depends on this emitting');
});
