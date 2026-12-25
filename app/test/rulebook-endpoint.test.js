'use strict';

/**
 * rulebook-endpoint.test.js — LIVE-AC Phase 3
 *
 * Smoke test for GET /api/v1/rulebooks on the running server.
 * Requires server.js to be running on port 7533.
 * Skips if server is not reachable.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const http = require('http');

const BASE = process.env.PP_TEST_BASE || 'http://127.0.0.1:7533';

function httpReq(path) {
  return new Promise(function (resolve, reject) {
    http.get(BASE + path, { timeout: 3000 }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { parsed = null; }
        resolve({ status: res.statusCode, body: parsed });
      });
    }).on('error', function (e) { resolve({ status: 0, body: null, error: e.message }); });
  });
}

describe('rulebook-endpoint', () => {

  it('GET /api/v1/rulebooks returns catalog (or skipped if server not running)', async () => {
    const res = await httpReq('/api/v1/rulebooks');
    if (res.status === 0) {
      console.log('[rulebook-endpoint] Server not reachable at ' + BASE + ' — skipping');
      return;
    }
    assert.strictEqual(res.status, 200, 'rulebooks endpoint returns 200');
    assert.ok(res.body, 'has JSON body');
    assert.strictEqual(res.body.ok, true, 'ok: true');
    assert.ok(Array.isArray(res.body.rulebooks), 'rulebooks is array');
    assert.ok(res.body.count > 0, 'has at least one rulebook');
    assert.ok(res.body.rulebooks.some(r => r.source === 'retail'), 'has retail rulebooks');
    assert.ok(res.body.rulebooks.some(r => r.source === 'firm'), 'has firm packs');
  });

  it('GET /api/v1/rulebooks?market=futures filters correctly', async () => {
    const res = await httpReq('/api/v1/rulebooks?market=futures');
    if (res.status === 0) return;
    assert.strictEqual(res.status, 200);
    if (res.body.count > 0) {
      for (const r of res.body.rulebooks) {
        assert.strictEqual(r.market, 'futures', r.packId + ' should be futures');
      }
    }
  });

  it('GET /api/v1/rulebooks?q=apex searches correctly', async () => {
    const res = await httpReq('/api/v1/rulebooks?q=apex');
    if (res.status === 0) return;
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.count > 0, 'apex search returns results');
  });

  it('GET /api/v1/rulebooks?accountType=live filters correctly', async () => {
    const res = await httpReq('/api/v1/rulebooks?accountType=live');
    if (res.status === 0) return;
    assert.strictEqual(res.status, 200);
    if (res.body.count > 0) {
      for (const r of res.body.rulebooks) {
        assert.strictEqual(r.accountType, 'live');
      }
    }
  });
});
