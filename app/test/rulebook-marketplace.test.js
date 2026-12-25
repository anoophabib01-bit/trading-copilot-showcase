'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { mountMarketplaceRoutes, validateRulebook, qualityScore } = require('../rulebook-marketplace.js');

function createServer() {
  return new Promise(function (resolve) {
    const srv = http.createServer();
    mountMarketplaceRoutes(srv);
    srv.listen(0, '127.0.0.1', function () {
      const port = srv.address().port;
      resolve({ server: srv, port: port });
    });
  });
}

function httpReq(opts, body) {
  return new Promise(function (resolve, reject) {
    const req = http.request(opts, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { parsed = null; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('rulebook-marketplace', () => {

  it('OPTIONS returns 204 with CORS', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/submit', method: 'OPTIONS',
      });
      assert.strictEqual(res.status, 204);
    } finally { server.close(); }
  });

  it('POST /submit without token returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/submit', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, { packId: 'test', type: 'prop' });
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('POST /submit without auth header returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/submit', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, {});
      assert.strictEqual(res.status, 401);
      assert.ok(res.body && res.body.error);
    } finally { server.close(); }
  });

  it('POST /approve/:id without auth returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/approve/test-id', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, {});
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('POST /reject/:id without auth returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/reject/test-id', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, {});
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('POST /rate/:id without auth returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/rate/test-id', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, { rating: 5 });
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('GET /pending without token returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/pending', method: 'GET',
      });
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('GET /ratings is public', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/rulebooks/ratings?id=nonexistent', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body && res.body.ok);
    } finally { server.close(); }
  });

  it('validateRulebook rejects invalid prop pack (direct, no HTTP)', () => {
    const r = validateRulebook({ packId: 'bad', firm: 'Test' }, { type: 'prop' });
    assert.strictEqual(r.valid, false);
    assert.ok(r.errors.some(e => e.includes('startBalance')));
    assert.ok(r.errors.some(e => e.includes('drawdown')));
    assert.ok(r.errors.some(e => e.includes('dailyLoss')));
  });

  it('validateRulebook rejects invalid retail pack (direct, no HTTP)', () => {
    const r = validateRulebook({ packId: 'bad', firm: 'Test' }, { type: 'retail' });
    assert.strictEqual(r.valid, false);
    assert.ok(r.errors.some(e => e.includes('accountSize')));
    assert.ok(r.errors.some(e => e.includes('market')));
  });

  it('qualityScore 0 for invalid rulebook (direct, no HTTP)', () => {
    const r = validateRulebook({ packId: 'bad', firm: 'Test' }, { type: 'prop' });
    assert.strictEqual(qualityScore({}, r), 0);
  });

  it('exports mountMarketplaceRoutes', () => {
    const mp = require('../rulebook-marketplace.js');
    assert.strictEqual(typeof mp.mountMarketplaceRoutes, 'function');
  });

  it('exports validateRulebook', () => {
    const mp = require('../rulebook-marketplace.js');
    assert.strictEqual(typeof mp.validateRulebook, 'function');
  });

  it('exports qualityScore', () => {
    const mp = require('../rulebook-marketplace.js');
    assert.strictEqual(typeof mp.qualityScore, 'function');
  });
});
