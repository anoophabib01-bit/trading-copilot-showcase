'use strict';
// ── overnight-scan.test.js (2026-09-23) ────────────────────────────────────
const { test } = require('node:test');
const assert = require('node:assert');
const S = require('../overnight-scan');

function bar(t, open, high, low, close) { return { t, open, high, low, close }; }

// 60 15m bars: flat first half (EMA9 == EMA15), a downtrend then uptrend so
// EMA9 crosses above EMA15 once.
function crossBars() {
  const out = [];
  let t = 0;
  let price = 100;
  for (let i = 0; i < 85; i++) {
    if (i < 20) { price = 100; }
    else if (i < 45) { price -= 1; }
    else { price += 1; }
    const o = price - 0.25, h = price + 0.5, l = price - 0.5, c = price;
    out.push(bar(t, o, h, l, c));
    t += 900000;
  }
  return out;
}

test('replays the D EMA9/15 cross in the window, with direction', () => {
  const b = crossBars();
  const setups = S.scan(b, []);
  const d = setups.filter((s) => s.playbook === 'D');
  assert.ok(d.some((s) => s.direction === 'SHORT'), 'the start of the downtrend must produce a SHORT cross');
  assert.ok(d.some((s) => s.direction === 'LONG'), 'the recovery must produce a LONG cross');
  assert.ok(d.every((s) => Number.isFinite(s.barTime)));
});

test('fromMs filters out setups before the last exit', () => {
  const b = crossBars();
  const lastBar = b[b.length - 1].t;
  const noLater = S.scan(b, [], { fromMs: lastBar + 1 });
  assert.strictEqual(noLater.length, 0, 'nothing forms after the window ends');
});

test('replays an engulfing A on 5m', () => {
  // prev red bar, curr green bar whose range and body fully engulf prev.
  const b5 = [
    bar(0, 100, 100.6, 99.4, 99.5),   // red
    bar(1, 99.3, 100.8, 99.2, 100.7),  // green, engulfs
  ];
  const setups = S.scan([], b5);
  const a = setups.filter((s) => s.playbook === 'A');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].direction, 'LONG');
});

test('a non-engulfing pair is NOT reported as an A setup', () => {
  const b5 = [bar(0, 100, 100.6, 99.4, 99.5), bar(1, 100.1, 100.3, 99.9, 100.2)];
  assert.strictEqual(S.scan([], b5).length, 0);
});

test('summary names each setup and never a probability or a call', () => {
  const s = S.summarize([{ playbook: 'D', direction: 'LONG', barTime: 1790000000000, close: 30000 }]);
  assert.ok(s.includes('D long'));
  assert.ok(!/\d+%/.test(s), 'without coverage args the summary stays percentage-free');
  assert.ok(!/buy|sell|take/i.test(s), 'no direction call — it names what formed');
});

test('coverage() counts present vs expected on a continuous grid', () => {
  const bars = [0, 1, 2].map((i) => bar(i * 900000, 100, 100.5, 99.5, 100));
  const c = S.coverage(bars, 0, 10 * 900000, 900000);
  assert.equal(c.present, 3);
  assert.equal(c.expected, 10);
  assert.equal(c.pct, 30);
});

test('T7: an empty window says its coverage — low coverage says treat as unknown', () => {
  const high = S.summarize([], { m15: { pct: 87 }, m5: { pct: 92 } });
  assert.ok(high.includes('87%'), 'high coverage is stated');
  assert.ok(high.includes('coverage 15m 87% · 5m 92%'));
  assert.ok(!/treat as unknown/.test(high), '87% is not unknown');
  const low = S.summarize([], { m15: { pct: 41 }, m5: { pct: null } });
  assert.ok(low.includes('41%'));
  assert.ok(low.includes('treat as unknown'), 'low coverage must say so rather than report absence as evidence');
  const none = S.summarize([], { m15: { pct: null }, m5: { pct: null } });
  assert.ok(none.includes('coverage unknown'));
});

test('T7: a non-empty window still states its coverage, and a percentage is only ever a coverage figure', () => {
  const s = S.summarize([{ playbook: 'D', direction: 'LONG', barTime: 1790000000000, close: 30000 }], { m15: { pct: 59 }, m5: { pct: 100 } });
  assert.ok(s.includes('coverage 15m 59% · 5m 100%'));
  assert.ok(s.includes('treat as unknown'), 'below 60% triggers unknown');
  assert.ok(!/(?:probability|chance|odds|likelihood)/i.test(s), 'the percentage must describe coverage, never a probability');
});

test('T7 wiring: the server passes coverage into the scan summary and the Brief renderer reads it', () => {
  const fs = require('fs');
  const path = require('path');
  const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(srv.includes('overnightScan.summarize(setups, { m15: cov15, m5: cov5 })'), 'runOvernightScan must pass coverage into the summary');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.ok(ui.includes('r.summary ||'), 'the Brief renderer must prefer the coverage-carrying summary');
  assert.ok(ui.includes("coverage ' + bits"), 'the Brief renderer must show the coverage line');
  assert.ok(ui.includes("'15m '"), 'the Brief renderer must show per-timeframe coverage');
});

test('an empty window is honestly empty', () => {
  assert.ok(S.summarize([]).includes('No Playbook D, A or B setup'));
});
