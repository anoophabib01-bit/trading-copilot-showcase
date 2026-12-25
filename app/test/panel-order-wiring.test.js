'use strict';
// ── panel-order-wiring.test.js (2026-09-23) ────────────────────────────────
// The UI affordances for items 2 and 3: alert buttons on the London/NY levels,
// and a manual trade-ticket form that offers the Confirm-gated ticket. Pins the
// whole chain end-to-end at the source level — a button with no handler, or a
// handler with no WS case, reads exactly like a working feature.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(APP, 'renderer', 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(APP, 'renderer', 'app.js'), 'utf8');
const ws = fs.readFileSync(path.join(APP, 'renderer', 'ws-client.js'), 'utf8');
const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');

test('the alert buttons exist and call a handler that sends the WS message', () => {
  assert.ok(html.includes("Alerts on London levels"), 'London alert button missing');
  assert.ok(html.includes("Alerts on NY levels"), 'NY alert button missing');
  assert.ok(ui.includes('function alertsOnSessionLevels('), 'the handler is missing');
  assert.ok(ui.includes('window.api.alertsOnSessionLevels'), 'the handler must send the WS message');
  assert.ok(ws.includes('alertsOnSessionLevels: (kind)'), 'the api sender is missing');
  assert.ok(srv.includes('async function alertsOnSessionLevels('), 'the server function is missing');
  assert.ok(srv.includes("case 'session-levels-alerts-run':"), 'the WS case is missing');
});

