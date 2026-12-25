'use strict';
// 2026-11-13: chat questions answered from the bars, without AI. Prompts below
// are the exact strings found in DATA/chat_archive (buttons, alerts, typed).
const test = require('node:test');
const assert = require('node:assert/strict');
const nc = require('../no-ai-chart');
const na = require('../no-ai-answers');

// Bars oldest first, unix seconds, one per `step` minutes. `path` is the close series;
// each bar spans ±2 points around its close so pivots follow the path.
function barsFrom(path, step = 240, start = 1794000000) {
  return path.map((c, i) => ({ time: start + i * step * 60, open: c, high: c + 2, low: c - 2, close: c }));
}
// Zig-zag that makes lower highs and lower lows (bearish), 30 bars.
const DOWN = [];
for (let k = 0; k < 6; k++) { const base = 1000 - k * 20; DOWN.push(base, base + 5, base + 10, base + 4, base - 2); }
const UP = DOWN.map((c) => 2000 - c);

const GATE_BEAR = { ok: true, bias: 'bearish', structure15m: 'bearish', structure1h: 'bearish', confirmation: 'confirmed' };
const GATE_NONE = { ok: false, bias: null, structure15m: 'unclear', structure1h: 'bullish', confirmation: null };

// ── what each prompt is recognised as ───────────────────────────────────────
test('the chips and typed chart questions are recognised exactly', () => {
  assert.deepEqual(nc.chartAsk('4H bias'), { kind: 'structure', tf: '240' });
  assert.deepEqual(nc.chartAsk('What is the 4H bias right now?'), { kind: 'structure', tf: '240' });
  assert.deepEqual(nc.chartAsk('what is the 1hr direction ?'), { kind: 'structure', tf: '60' });
  assert.deepEqual(nc.chartAsk('what is 1hr time doing?'), { kind: 'structure', tf: '60' });
  assert.deepEqual(nc.chartAsk("what's the bias today?"), { kind: 'structure', tf: '15' });
  assert.equal(nc.chartAsk('how am I doing today?'), null);
  assert.equal(nc.chartAsk('Full analysis: read 4H, 1H and 15M structure — give me the setup, bias and key levels.').kind, 'analysis');
  assert.deepEqual(nc.chartAsk('Analyze MNQ — full top-down'), { kind: 'analysis', symbol: 'MNQ' });
  assert.deepEqual(nc.chartAsk('Analyze MGC — full top-down'), { kind: 'analysis', symbol: 'MGC' });
  assert.equal(nc.chartAsk('Run a complete top-down analysis: Daily → 4H → 1H → 15M. Read the chart at each timeframe using MCP. Give me: bias direction, key level, whether any Playbook A or B setup is forming right now, and exactly what to wait for.').kind, 'analysis');
});

test('a decision or a GO/NO-GO is never taken as a chart read', () => {
  assert.equal(nc.chartAsk('should I go long with the 4H bias?'), null);
  assert.equal(nc.chartAsk('Run the full pre-session GO/NO-GO checklist. Read the live chart, get current price and 4H bias, check key level. Issue GO or NO-GO based on account rules and my current mode.'), null);
  assert.equal(nc.chartAsk('Should I take a trade right now? Debate it.'), null);
});

test('a long message that mentions a timeframe is not a chart question', () => {
  const q = 'Same mistake again and again and today again I oversold with 14 lots. After coming to break even I was supposed to take a 15 min gap, which I did not. I am doing it better only when I scalp small.';
  assert.equal(nc.chartAsk(q), null);
});

test('alert prompts are parsed, old and new wording', () => {
  assert.deepEqual(
    nc.chartAsk('FVG ALERT: BULLISH fair value gap detected on 30M at 12:00:08 IST (4360.60-4364.00). This is the displacement step of Playbook B — help me confirm whether an SFP/liquidity raid preceded it, and what the retrace entry would look like.'),
    { kind: 'fvg-alert', direction: 'bullish', tf: '30', label: '30M', gapLow: 4360.6, gapHigh: 4364 });
  assert.deepEqual(
    nc.chartAsk('ENGULF ALERT: BEARISH engulfing candle detected on 5M at 15:35:10 IST. Based on this signal, what should I do next? Check the chart and walk me through the entry setup.'),
    { kind: 'engulf-alert', direction: 'bearish', tf: '5', label: '5M' });
  assert.deepEqual(
    nc.chartAsk('ENGULF ALERT: BULLISH engulfing candle closed on 15M at 10:15:02 IST. 15M bias bearish. I have not decided a side. Tell me what the chart supports, including whether the honest answer is No Action.'),
    { kind: 'engulf-alert', direction: 'bullish', tf: '15', label: '15M' });
});

// ── structure (the 4H bias chip) ────────────────────────────────────────────
test('4H bias names the structure, the line that breaks it, and the app gate', () => {
  const a = nc.render({ ask: { kind: 'structure', tf: '240' }, symbol: 'MNQZ6', price: 905.25, frames: { 240: barsFrom(DOWN) }, gate: GATE_BEAR });
  assert.match(a, /MNQZ6 905\.25 · 4H bearish \(LH-LL\)/);
  assert.match(a, /close above \d/);
  assert.match(a, /Gate \(15M\): bearish, 1H confirms/);
  assert.doesNotMatch(a, /\b(buy|sell|enter|go long|go short)\b/i);
});

test('a bullish frame names the swing low as the line', () => {
  const a = nc.render({ ask: { kind: 'structure', tf: '60' }, frames: { 60: barsFrom(UP, 60) }, gate: null });
  assert.match(a, /1H bullish/);
  assert.match(a, /close below \d/);
});

test('too few bars is said plainly, never guessed', () => {
  const a = nc.render({ ask: { kind: 'structure', tf: '240' }, frames: { 240: barsFrom(DOWN.slice(0, 10)) } });
  assert.match(a, /4H not enough bars/);
});

test('no bars at all says the chart cannot be read', () => {
  assert.match(nc.render({ ask: { kind: 'structure', tf: '240' }, frames: {} }), /can't read the chart/);
  assert.match(nc.render(null), /can't read the chart/);
});

test('an unclear gate is reported as no bias', () => {
  const a = nc.render({ ask: { kind: 'structure', tf: '240' }, frames: { 240: barsFrom(DOWN) }, gate: GATE_NONE });
  assert.match(a, /no bias/i);
});

// ── full analysis ───────────────────────────────────────────────────────────
test('full analysis gives every frame, the two nearest levels each side and open FVGs', () => {
  const levels = {
    pdh: 960, pdl: 880, pwh: 1010, pwl: 850, weekOpen: 930, monthOpen: null, todayHigh: 915, todayLow: 899,
    swingHighs: [940], swingLows: [870], sessions: [{ name: 'Asia', high: 925, low: 895 }],
    fvgs: [{ direction: 'BEARISH', gapLow: 918, gapHigh: 921 }, { direction: 'BULLISH', gapLow: 860, gapHigh: 862 }],
  };
  const a = nc.render({
    ask: { kind: 'analysis', symbol: 'MNQ' }, symbol: 'MNQZ6', price: 905,
    frames: { 240: barsFrom(DOWN), 60: barsFrom(DOWN, 60), 15: barsFrom(UP, 15) }, gate: GATE_BEAR, levels,
  });
  assert.match(a, /4H bearish \(LH-LL\) · 1H bearish \(LH-LL\) · 15M bullish \(HH-HL\)/);
  // nearest above first, nearest below first
  assert.match(a, /Above: Today high 915 \(\+10\), Asia high 925 \(\+20\)$/m);
  assert.match(a, /Below: Today low 899 \(−6\), Asia low 895 \(−10\)$/m);
  assert.match(a, /FVG: bear 918–921/);
  assert.match(a, /needs AI/);
  assert.doesNotMatch(a, /\b(buy|sell|enter)\b/i);
});

test('analysis of a symbol the app is not reading says so', () => {
  const a = nc.render({ ask: { kind: 'analysis', symbol: 'MGC' }, symbol: 'MNQZ6', price: 905, frames: { 240: barsFrom(DOWN) } });
  assert.match(a, /reading MNQZ6, not MGC/);
});

// ── alerts ──────────────────────────────────────────────────────────────────
// 30M bars: drift down, sweep the swing low and close back above, then a bullish gap.
function fvgBars() {
  const p = [110, 108, 104, 106, 109, 107, 103, 105, 108, 106];   // swing lows ~102 and ~101
  const b = barsFrom(p, 30);
  const t = b[b.length - 1].time;
  const add = (o, h, l, c) => b.push({ time: t + (b.length - p.length + 1) * 1800, open: o, high: h, low: l, close: c });
  add(104, 105, 99, 103.5);   // raid: wicks under 101, closes back above
  add(103.5, 108, 103, 107);  // A: high 108
  add(107, 116, 107, 115);    // displacement
  add(115, 118, 112, 117);    // C: low 112 → bullish gap 108–112
  return b;
}

test('FVG alert: finds the gap, the raid before it, the gate and where price is', () => {
  const ask = nc.chartAsk('FVG ALERT: BULLISH fair value gap detected on 30M at 12:00:08 IST (108.00-112.00). This is the displacement step of Playbook B — help me confirm whether an SFP/liquidity raid preceded it, and what the retrace entry would look like.');
  const a = nc.render({ ask, price: 117, frames: { 30: fvgBars() }, gate: GATE_BEAR });
  assert.match(a, /Raid first: yes/);
  assert.match(a, /wick 99/);
  assert.match(a, /Against the gate/);
  assert.match(a, /above the gap/);
  assert.match(a, /Your call/);
});

test('FVG alert with no raid says the first step is missing', () => {
  const b = barsFrom([100, 101, 102, 103, 104, 105, 106, 107, 108, 109], 30);
  const t = b[b.length - 1].time;
  b.push({ time: t + 1800, open: 109, high: 110, low: 108, close: 109.5 });
  b.push({ time: t + 3600, open: 110, high: 118, low: 110, close: 117 });
  b.push({ time: t + 5400, open: 117, high: 120, low: 113, close: 119 });   // gap 110–113
  const a = nc.render({ ask: { kind: 'fvg-alert', direction: 'bullish', tf: '30', label: '30M', gapLow: 110, gapHigh: 113 }, price: 111, frames: { 30: b }, gate: null });
  assert.match(a, /Raid first: no/);
  assert.match(a, /inside the gap/);
});

test('FVG alert that cannot find the gap says so', () => {
  const a = nc.render({ ask: { kind: 'fvg-alert', direction: 'bullish', tf: '30', label: '30M', gapLow: 5000, gapHigh: 5010 }, frames: { 30: barsFrom(DOWN, 30) } });
  assert.match(a, /isn't in my bars/);
});

test('engulf alert: with or against the gate, and No Action when there is no bias', () => {
  const b = barsFrom([100, 102, 104, 103, 105], 5);
  const t = b[b.length - 1].time;
  b.push({ time: t + 300, open: 106, high: 107, low: 104, close: 104.5 });   // bearish bar
  b.push({ time: t + 600, open: 104, high: 108, low: 103, close: 107.5 });   // bullish engulf
  const ask = { kind: 'engulf-alert', direction: 'bullish', tf: '5', label: '5M' };
  assert.match(nc.render({ ask, frames: { 5: b }, gate: GATE_BEAR }), /Against the gate/);
  assert.match(nc.render({ ask, frames: { 5: b }, gate: GATE_NONE }), /No Action/);
  assert.match(nc.render({ ask, frames: { 5: b }, gate: { ...GATE_BEAR, bias: 'bullish', structure15m: 'bullish' } }), /With the gate/);
});

// ── last N trades ───────────────────────────────────────────────────────────
const ROWS = [
  { t: 1794237127000, x: 1794240783000, size: 2, pnl: 454.7, side: 'LONG', ep: 27810.125, xp: 27924.75, mp: 114.63, hold: 3656, symbol: 'MNQZ6', flags: ['hold-exceeded', 'no-stop'] },
  { t: 1794410636000, x: 1794410653000, size: 11, pnl: -76.9, side: 'SHORT', ep: 28306.11, xp: 28308.66, mp: -2.55, hold: 17, symbol: 'MNQZ6', flags: ['oversize'] },
  { t: 1794300000000, x: 1794300600000, size: 1, pnl: 20, side: 'SHORT', ep: 28000, xp: 27990, mp: 10, hold: 600, symbol: 'MNQZ6', flags: [] },
];

test('last N trades is recognised, including "last5"', () => {
  assert.equal(nc.tradesAsk('last 5 trade details with dollars and points and size'), 5);
  assert.equal(nc.tradesAsk('last5 trade details along which side did i take ?'), 5);
  assert.equal(nc.tradesAsk('last 10 trade details'), 10);
  assert.equal(nc.tradesAsk('my last trade'), 1);
  assert.equal(nc.tradesAsk('last 500 trades'), 20);
  assert.equal(nc.tradesAsk('show my trades today'), null);
});

test('last trades lists newest first with side, size, points, dollars and flags', () => {
  const a = nc.lastTrades(ROWS, 2);
  const lines = a.split('\n');
  assert.match(lines[0], /Last 2 trades/);
  assert.match(lines[1], /SHORT 11 ·/);
  assert.match(lines[1], /−2\.55 pts/);
  assert.match(lines[1], /−\$76\.90/);
  assert.match(lines[1], /17s/);
  assert.match(lines[1], /oversize/);
  assert.match(lines[2], /SHORT 1 ·/);
});

test('asking for more trades than exist lists what there is', () => {
  assert.match(nc.lastTrades(ROWS, 10), /Last 3 trades/);
  assert.match(nc.lastTrades([], 5), /No trades on record/);
});

// ── through the router ──────────────────────────────────────────────────────
test('the router answers chart asks from ctx.chart and trades from ctx.recentTrades', () => {
  assert.match(na.answer('4H bias', { chart: { ask: { kind: 'structure', tf: '240' }, frames: { 240: barsFrom(DOWN) } } }), /4H bearish/);
  assert.match(na.answer('4H bias', {}), /can't read the chart/);
  assert.match(na.answer('last 10 trade details', { recentTrades: ROWS }), /Last 3 trades/);
});

// Anoop, 2026-11-13: answers must be short and quick to read.
test('every chart answer stays within 8 short lines', () => {
  const levels = { pdh: 960, pdl: 880, pwh: 1010, pwl: 850, weekOpen: 930, monthOpen: 990, todayHigh: 915, todayLow: 899, swingHighs: [940, 950], swingLows: [870, 860], sessions: [{ name: 'Asia', high: 925, low: 895 }], fvgs: [{ direction: 'BEARISH', gapLow: 918, gapHigh: 921 }, { direction: 'BULLISH', gapLow: 860, gapHigh: 862 }, { direction: 'BULLISH', gapLow: 840, gapHigh: 842 }] };
  const frames = { 240: barsFrom(DOWN), 60: barsFrom(DOWN, 60), 15: barsFrom(UP, 15), 30: fvgBars(), 5: barsFrom(DOWN, 5) };
  const asks = [{ kind: 'structure', tf: '240' }, { kind: 'analysis', symbol: 'MGC' }, { kind: 'fvg-alert', direction: 'bullish', tf: '30', label: '30M', gapLow: 108, gapHigh: 112 }, { kind: 'engulf-alert', direction: 'bearish', tf: '5', label: '5M' }];
  for (const ask of asks) {
    const lines = nc.render({ ask, symbol: 'MNQZ6', price: 905, frames, gate: GATE_BEAR, levels }).split('\n');
    assert.ok(lines.length <= 8, ask.kind + ' has ' + lines.length + ' lines');
    for (const l of lines) assert.ok(l.length <= 80, ask.kind + ': "' + l + '"');
  }
});

// ── cloud desk: no bars, the Connector's results instead ────────────────────
const CLOUD = {
  symbol: 'MNQ', price: 905, gate: GATE_BEAR, frames: {},
  reads: { 240: 'bearish', 60: 'bearish', 15: 'unclear' },
  near: [{ label: 'PDH', price: 960 }, { label: 'Asia high', price: 925 }, { label: 'Today low', price: 899 }, { label: 'PDL', price: 880 }, { label: 'PWL', price: 850 }],
};

test('cloud desk: bias is answered from the Connector result, with no flip level', () => {
  const a = nc.render({ ...CLOUD, ask: { kind: 'structure', tf: '240' } });
  assert.equal(a, 'MNQ 905 · 4H bearish\nGate (15M): bearish, 1H confirms.');
  assert.match(nc.render({ ...CLOUD, ask: { kind: 'structure', tf: '15' } }), /15M mixed/);
});

test('cloud desk: full analysis uses the reads and the levels worked out on the PC', () => {
  const a = nc.render({ ...CLOUD, ask: { kind: 'analysis' } });
  assert.match(a, /4H bearish · 1H bearish · 15M mixed/);
  assert.match(a, /Above: Asia high 925 \(\+20\), PDH 960 \(\+55\)$/m);
  assert.match(a, /Below: Today low 899 \(−6\), PDL 880 \(−25\)$/m);
  assert.doesNotMatch(a, /FVG/);
});

test('cloud desk: with no result arriving it says it cannot read the chart', () => {
  assert.match(nc.render({ ask: { kind: 'structure', tf: '240' }, frames: {} }), /can't read the chart/);
  assert.match(nc.render({ ask: { kind: 'analysis' }, frames: {} }), /can't read the chart/);
});

test('cloud desk: a plan without the chart checks is told which plan has them', () => {
  for (const ask of [{ kind: 'structure', tf: '240' }, { kind: 'analysis' }]) {
    const a = nc.render({ ask, frames: {}, locked: true });
    assert.match(a, /Elite plan/);
    assert.doesNotMatch(a, /can't read/);
  }
  assert.match(na.answer('Power of 3', { po3: { locked: true } }), /Elite plan/);
  // with the checks running, nothing is locked even when the flag is set by mistake
  assert.match(nc.render({ ...CLOUD, locked: true, ask: { kind: 'structure', tf: '240' } }), /4H bearish/);
});

test('cloud desk: the catalogue marks only the chart questions as locked', () => {
  const locked = na.catalogueFor(true).filter((e) => e.locked).map((e) => e.q);
  assert.deepEqual(locked, ['4H bias', '1H direction', '15M bias', 'Full analysis', 'Power of 3']);
  assert.ok(na.catalogueFor(false).every((e) => !e.locked));
});
