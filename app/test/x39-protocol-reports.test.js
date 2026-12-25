'use strict';
// X39 (2026-11-20): the startup health checks ran on the server, but the new desk had no case for
// their reports, so every result was dropped silently. Pin: each report type the server broadcasts
// has a handler in the new UI's socket client.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const liveWs = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js'), 'utf8');

for (const type of ['health-protocol-report', 'feed-protocol-report', 'self-repair']) {
  test(`server broadcasts ${type} and the new UI handles it`, () => {
    assert.ok(server.includes(`'${type}'`), `server.js no longer sends ${type}`);
    assert.ok(liveWs.includes(`case '${type}'`), `live-ws.js has no case for ${type}`);
  });
}
