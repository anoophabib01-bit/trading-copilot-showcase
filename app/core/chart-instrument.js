'use strict';
/* chart-instrument.js - one answer to "what is the chart on?" (2026-11-01) */

// The chart is one shared object. The trader changes it, and the app moves it
// too: the PO3 watch parks on the other instrument for a few seconds. Before
// this, every consumer kept its own idea of the symbol, so an armed MNQ setup
// survived a switch to gold and had its stop compared with a gold price, and V3
// relabelled itself from whichever quote came back last.
//
// A change counts only when two reads in a row agree and neither was taken
// during the app's own move. One stray read can never rename the instrument.

// PURE. No clock, no I/O.

const { contractRoot } = require('../instruments');

function createTracker(initial) {
  let current = initial || null;
  let pending = null;
  return {
    get symbol() { return current; },
    get root() { return current ? contractRoot(current) : null; },
    observe(symbol, opts) {
      const o = opts || {};
      if (!symbol || o.ownMove) { pending = null; return { changed: false }; }
      if (current === null) { current = symbol; pending = null; return { changed: true, first: true, from: null, to: symbol }; }
      if (symbol === current) { pending = null; return { changed: false }; }
      if (pending !== symbol) { pending = symbol; return { changed: false, pending: true }; }
      const from = current;
      current = symbol;
      pending = null;
      return { changed: true, first: false, from, to: symbol, sameInstrument: contractRoot(from) === contractRoot(symbol) };
    },
  };
}

// A delayed chart must stay on the delayed feed when the PO3 watch swaps, or it
// asks TradingView for a real-time symbol the account may not have.
function pairedSymbol(symbol) {
  const root = contractRoot(symbol);
  const delayed = /_DL:/i.test(String(symbol));
  if (root === 'MNQ') return delayed ? 'COMEX_MINI_DL:MGC1!' : 'COMEX_MINI:MGC1!'; // F2: futures symbol parsing, forex symbols replace it
  if (root === 'MGC') return delayed ? 'CME_MINI_DL:MNQ1!' : 'CME_MINI:MNQ1!'; // F2: futures symbol parsing, forex symbols replace it
  return null;
}

// Unknown either way means the check cannot help, so it does not block.
function sameInstrument(a, b) {
  if (!a || !b) return true;
  return contractRoot(a) === contractRoot(b);
}

module.exports = { createTracker, pairedSymbol, sameInstrument };
