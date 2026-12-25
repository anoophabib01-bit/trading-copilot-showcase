'use strict';
// ── Tests for pre-session-brief.js, session-ritual.js, regression-detector.js ─

const assert = require('node:assert');

// ═══════════════════════════════════════════════════════════════════════════════
// PRE-SESSION BRIEF
// ═══════════════════════════════════════════════════════════════════════════════
{
  const { assemble, renderText } = require('../pre-session-brief');

  // Empty input
  {
    const r = assemble({});
    assert.strictEqual(r.ready, false);
    console.log('PASS: empty input = not ready');
  }

  // Full input
  {
    const r = assemble({
      overnight: { asia: { high: 21350, low: 21280, close: 21310 }, london: { high: 21380, low: 21250, close: 21320 } },
      keyLevels: { pdh: 21400, pdl: 21250, pwh: 21450, pwl: 21200 },
      yesterday: { topMistake: 'oversize', bestSetup: 'engulf', bias: 'BULLISH', pnl: 340 },
      calendar: [
        { name: 'CPI', time: 1000000 + 900000, impact: 'high' },
        { name: 'Fed Speech', time: 1000000 + 1800000, impact: 'medium' },
      ],
      carryPositions: [{ instrument: 'MNQ', entryTime: 1000000 - 3600000, pnl: -180, heldMinutes: 60 }],
      sessionTimer: { opensAt: 1000000 + 900000, minutesUntilOpen: 15 },
    });
    assert.strictEqual(r.ready, true);
    assert.strictEqual(r.sections.length, 5);
    assert.strictEqual(r.minutesUntilOpen, 15);
    console.log('PASS: full brief assembled');
  }

  // Renders text
  {
    const r = assemble({
      keyLevels: { pdh: 21400, pdl: 21250 },
      yesterday: { bias: 'BULLISH' },
      calendar: [{ name: 'NFP', time: 1000000 + 900000, impact: 'high' }],
    });
    const text = renderText(r);
    assert.ok(text.includes('PRE-SESSION BRIEF'));
    assert.ok(text.includes('pdh') || text.includes('PDH'));
    assert.ok(text.includes('21,400'));
    console.log('PASS: brief renders readable text');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// SESSION RITUALS
// ═══════════════════════════════════════════════════════════════════════════════
{
  const { defaultOpenRitual, defaultCloseRitual, isOpenComplete, isCloseComplete, answerOpen, answerClose } = require('../session-ritual');

  // Open ritual
  {
    let r = defaultOpenRitual();
    assert.strictEqual(isOpenComplete(r), false);
    console.log('PASS: open ritual starts incomplete');

    let a = answerOpen(r, 'bias', 'BULLISH');
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.ritual.bias, 'BULLISH');
    assert.strictEqual(a.complete, false);
    console.log('PASS: bias accepted');

    a = answerOpen(a.ritual, 'bias', 'MAYBE');
    assert.strictEqual(a.ok, false);
    console.log('PASS: invalid bias rejected');

    a = answerOpen(a.ritual || defaultOpenRitual(), 'invalidation', 'break below 21250');
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.ritual.invalidation, 'break below 21250');
    console.log('PASS: invalidation accepted');

    a = answerOpen(a.ritual, 'invalidation', 'x');
    assert.strictEqual(a.ok, false);
    console.log('PASS: short invalidation rejected');

    a = answerOpen(a.ritual || defaultOpenRitual(), 'maxLoss', '300');
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.ritual.maxLoss, 300);
    assert.strictEqual(a.complete, true, 'all 3 = complete');
    console.log('PASS: maxLoss completes open ritual');
  }

  // Close ritual
  {
    let r = defaultCloseRitual();
    assert.strictEqual(isCloseComplete(r), false);
    console.log('PASS: close ritual starts incomplete');

    let a = answerClose(r, 'planAdherence', 'partially');
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.ritual.planAdherence, 'partially');
    console.log('PASS: planAdherence accepted');

    a = answerClose(a.ritual, 'planAdherence', 'maybe');
    assert.strictEqual(a.ok, false);
    console.log('PASS: invalid adherence rejected');

    a = answerClose(a.ritual || defaultCloseRitual(), 'didWell', 'Waited for my setup');
    assert.strictEqual(a.ok, true);
    console.log('PASS: didWell accepted');

    a = answerClose(a.ritual || defaultCloseRitual(), 'toImprove', 'Need to size down after losses');
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.complete, true, 'all 3 = complete');
    console.log('PASS: close ritual complete');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// REGRESSION DETECTOR
// ═══════════════════════════════════════════════════════════════════════════════
{
  const { detect } = require('../regression-detector');

  // No regressions
  {
    const r = detect({ oversize: 1 }, { oversize: 7 });
    assert.strictEqual(r.length, 0, '1/7 = 14% = no regression');
    console.log('PASS: no false positives');
  }

  // Regression detected
  {
    const r = detect({ oversize: 4 }, { oversize: 5 });
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].mistakeKind, 'oversize');
    assert.strictEqual(r[0].severity, 'medium', '4/5 = 80% = medium');
    console.log('PASS: regression detected at 80%');
  }

  // High severity (at or above previous)
  {
    const r = detect({ oversize: 6 }, { oversize: 5 });
    assert.strictEqual(r[0].severity, 'high', '6/5 = 120% = high');
    console.log('PASS: high severity when above previous');
  }

  // Multiple regressions sorted by severity
  {
    const r = detect({ oversize: 6, revenge: 2 }, { oversize: 5, revenge: 3 });
    assert.strictEqual(r.length, 2);
    assert.strictEqual(r[0].mistakeKind, 'oversize', 'high first');
    assert.strictEqual(r[1].mistakeKind, 'revenge', 'medium second');
    console.log('PASS: sorted by severity');
  }

  // No previous data — no regression
  {
    const r = detect({ oversize: 3 }, {});
    assert.strictEqual(r.length, 0);
    console.log('PASS: no previous data = no regression');
  }
}

console.log('\nAll new module tests passed.');
