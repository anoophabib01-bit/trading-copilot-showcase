'use strict';
// Connector 1.0 (Phase 2): the add-on's C# levels check replays connector/vectors/levels.json at load. That file and its
// C# copy are computed by THIS app's key-levels.js + level-watch.js; if either module changes how levels are worked out,
// this fails until the vectors are regenerated (node connector/vectors/make-levels.mjs) and the add-on is rebuilt.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('the Connector levels vectors match what level-watch.js says today (JSON and the C# copy)', () => {
  const script = path.join(__dirname, '..', '..', 'connector', 'vectors', 'make-levels.mjs');
  const r = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});

// Connector 1.0 (Phase 4): the chart checks (slice B). connector/vectors/signals.json and its C# copy are computed by
// app/connector-signals.js over the app's own detectors; a change to any of them fails here until the vectors are
// regenerated (node connector/vectors/make-signals.mjs) and the add-on is rebuilt in NinjaTrader.
test('the Connector chart-check vectors match what the app\'s detectors say today (JSON and the C# copy)', () => {
  const script = path.join(__dirname, '..', '..', 'connector', 'vectors', 'make-signals.mjs');
  const r = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});
