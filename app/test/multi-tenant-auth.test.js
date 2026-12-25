'use strict';

/**
 * multi-tenant-auth.test.js — LIVE-AC Phase 2
 *
 * Tests for the Supabase Auth routes using real HTTP servers.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { mountAuthRoutes } = require('../multi-tenant-auth.js');

function createAuthServer() {
  return new Promise(function (resolve) {
    const srv = http.createServer();
    mountAuthRoutes(srv);
    srv.listen(0, '127.0.0.1', function () {
      const port = srv.address().port;
      resolve({ server: srv, port: port, base: 'http://127.0.0.1:' + port });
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
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('multi-tenant-auth', () => {

  it('OPTIONS /api/v1/auth/signup returns 204 with CORS headers', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/signup', method: 'OPTIONS',
        headers: { Origin: 'http://localhost:7533' },
      });
      assert.strictEqual(res.status, 204);
      assert.ok(res.headers['access-control-allow-origin'], 'has CORS origin');
    } finally { server.close(); }
  });

  it('POST /api/v1/auth/signup with invalid JSON returns 400', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/signup', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, 'not json');
      assert.strictEqual(res.status, 400);
      assert.ok(res.body && res.body.error);
    } finally { server.close(); }
  });

  it('POST /api/v1/auth/signup with empty body returns 400', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/signup', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      assert.strictEqual(res.status, 400);
    } finally { server.close(); }
  });

  it('GET /api/v1/auth/me without token returns 401', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/me', method: 'GET',
      });
      assert.strictEqual(res.status, 401);
      assert.ok(res.body && res.body.error);
    } finally { server.close(); }
  });

  it('POST /api/v1/auth/login with empty body returns 400', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/login', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      assert.strictEqual(res.status, 400);
    } finally { server.close(); }
  });

  it('POST /api/v1/auth/reset-password with empty body returns 400', async () => {
    const { server, port } = await createAuthServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/auth/reset-password', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      assert.strictEqual(res.status, 400);
    } finally { server.close(); }
  });

  it('exports mountAuthRoutes as function', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.strictEqual(typeof auth.mountAuthRoutes, 'function');
  });

  it('exports verifyJwt as function', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.strictEqual(typeof auth.verifyJwt, 'function');
  });

  it('exports extractBearer as function', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.strictEqual(typeof auth.extractBearer, 'function');
  });

  it('extractBearer strips Bearer prefix', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.strictEqual(auth.extractBearer({ headers: { Authorization: 'Bearer abc123' } }), 'abc123');
    assert.strictEqual(auth.extractBearer({ headers: { authorization: 'Bearer abc123' } }), 'abc123');
  });

  it('extractBearer handles missing header', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.strictEqual(auth.extractBearer({}), '');
  });

  it('has SUPABASE_URL set', () => {
    const auth = require('../multi-tenant-auth.js');
    assert.ok(auth.SUPABASE_URL, 'SUPABASE_URL is set');
    assert.ok(auth.SUPABASE_URL.includes('supabase.co'), 'is a Supabase URL');
  });
});
