'use strict';

/**
 * phase2-integration.test.js — LIVE-AC Phase 2
 *
 * Integration test: signup → login → create account → rulebook resolution.
 * Runs ONLY when SUPABASE_SERVICE_ROLE_KEY is set (live DB available).
 * Skips silently otherwise.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const crypto = require('crypto');

const { mountAuthRoutes } = require('../multi-tenant-auth.js');
const { mountAccountRoutes } = require('../account-registry.js');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fwmraeirutptwkibeurs.supabase.co';
const HAS_DB = !!process.env.SUPABASE_SERVICE_ROLE_KEY;

let authServer, accountServer;
let authPort, accountPort;
let testEmail, testPassword = "password12345";
let accessToken, userId;

function createServers() {
  return new Promise(function (resolve) {
    authServer = http.createServer();
    accountServer = http.createServer();
    mountAuthRoutes(authServer);
    mountAccountRoutes(accountServer);
    authServer.listen(0, '127.0.0.1', function () {
      authPort = authServer.address().port;
      accountServer.listen(0, '127.0.0.1', function () {
        accountPort = accountServer.address().port;
        resolve({ authPort, accountPort });
      });
    });
  });
}

function closeServers() {
  if (authServer) { try { authServer.close(); } catch (_) {} }
  if (accountServer) { try { accountServer.close(); } catch (_) {} }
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

function authReq(method, path, body, token) {
  return httpReq({
    hostname: '127.0.0.1', port: authPort,
    path: path, method: method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': 'Bearer ' + token } : {}),
    },
  }, body);
}

function accountReq(method, path, body, token) {
  return httpReq({
    hostname: '127.0.0.1', port: accountPort,
    path: path, method: method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': 'Bearer ' + token } : {}),
    },
  }, body);
}

describe('phase2-integration', () => {

  if (!HAS_DB) {
    it('skipped — no SUPABASE_SERVICE_ROLE_KEY', () => {});
    return;
  }

  it('signup creates a user', async () => {
    testEmail = 'test-' + crypto.randomBytes(4).toString('hex') + '@pp-test.local';
    testPassword = 'test-password';
    await createServers();

    const res = await authReq('POST', '/api/v1/auth/signup', {
      email: testEmail, password: testPassword,
    });
    assert.ok(res.status === 200 || res.status === 201, 'signup succeeded: ' + JSON.stringify(res.body));
    assert.ok(res.body && (res.body.user || res.body.session), 'has user or session');
    if (res.body && res.body.session) {
      accessToken = res.body.session.access_token;
      userId = res.body.user && res.body.user.id;
    }
    closeServers();
  });

  it('login returns JWT for valid credentials', async () => {
    await createServers();
    // Ensure user exists
    await authReq('POST', '/api/v1/auth/signup', { email: testEmail, password: testPassword });

    const res = await authReq('POST', '/api/v1/auth/login', {
      email: testEmail, password: testPassword,
    });
    assert.ok(res.status === 200, 'login succeeded');
    assert.ok(res.body && res.body.session, 'has session');
    assert.ok(res.body.session.access_token, 'has access token');
    accessToken = res.body.session.access_token;
    userId = res.body.user && res.body.user.id;
    closeServers();
  });

  it('GET /api/v1/auth/me returns user with valid token', async () => {
    await createServers();
    const login = await authReq('POST', '/api/v1/auth/login', { email: testEmail, password: testPassword });
    accessToken = login.body.session.access_token;

    const res = await authReq('GET', '/api/v1/auth/me', null, accessToken);
    assert.strictEqual(res.status, 200, '/me returns 200');
    assert.ok(res.body && res.body.email === testEmail, 'email matches');
    closeServers();
  });

  it('login with wrong password returns 401', async () => {
    await createServers();
    const res = await authReq('POST', '/api/v1/auth/login', {
      email: testEmail, password: 'wrong-password',
    });
    assert.strictEqual(res.status, 401, 'wrong password → 401');
    closeServers();
  });

  it('POST /api/v1/accounts creates an account', async () => {
    await createServers();
    const login = await authReq('POST', '/api/v1/auth/login', { email: testEmail, password: testPassword });
    const token = login.body.session.access_token;

    const res = await accountReq('POST', '/api/v1/accounts', {
      platform: 'mt5', broker: 'ICMarkets', account_type: 'live', market: 'forex', label: 'Test live account',
    }, token);
    assert.ok(res.status === 200 || res.status === 201, 'account created: ' + JSON.stringify(res.body));
    assert.ok(res.body && res.body.id, 'has account id');
    assert.strictEqual(res.body.platform, 'mt5');
    assert.strictEqual(res.body.market, 'forex');
    closeServers();
  });

  it('GET /api/v1/accounts lists user accounts', async () => {
    await createServers();
    const login = await authReq('POST', '/api/v1/auth/login', { email: testEmail, password: testPassword });
    const token = login.body.session.access_token;

    await accountReq('POST', '/api/v1/accounts', {
      platform: 'mt5', broker: 'ICMarkets', account_type: 'live', market: 'forex',
    }, token);

    const res = await accountReq('GET', '/api/v1/accounts', null, token);
    assert.strictEqual(res.status, 200, 'list returns 200');
    assert.ok(Array.isArray(res.body), 'returns array');
    assert.ok(res.body.length >= 1, 'has at least one account');
    closeServers();
  });

  it('PATCH /api/v1/accounts/:id updates account', async () => {
    await createServers();
    const login = await authReq('POST', '/api/v1/auth/login', { email: testEmail, password: testPassword });
    const token = login.body.session.access_token;

    const created = await accountReq('POST', '/api/v1/accounts', {
      platform: 'mt5', broker: 'ICMarkets', account_type: 'live', market: 'forex',
    }, token);
    const accountId = created.body.id;

    const res = await accountReq('PATCH', '/api/v1/accounts/' + accountId, {
      label: 'Updated label', market: 'crypto',
    }, token);
    assert.strictEqual(res.status, 200, 'update returns 200');
    assert.strictEqual(res.body.label, 'Updated label');
    assert.strictEqual(res.body.market, 'crypto');
    closeServers();
  });

  it('DELETE /api/v1/accounts/:id removes account', async () => {
    await createServers();
    const login = await authReq('POST', '/api/v1/auth/login', { email: testEmail, password: testPassword });
    const token = login.body.session.access_token;

    const created = await accountReq('POST', '/api/v1/accounts', {
      platform: 'mt5', broker: 'ICMarkets', account_type: 'live', market: 'forex',
    }, token);
    const accountId = created.body.id;

    const res = await accountReq('DELETE', '/api/v1/accounts/' + accountId, null, token);
    assert.ok(res.status === 200 || res.status === 204, 'delete succeeds');

    const list = await accountReq('GET', '/api/v1/accounts', null, token);
    assert.ok(!list.body.some(a => a.id === accountId), 'account removed');
    closeServers();
  });

  it('invalid token returns 401 for accounts', async () => {
    await createServers();
    const res = await accountReq('GET', '/api/v1/accounts', null, 'invalid-token-xyz');
    assert.strictEqual(res.status, 401, 'invalid token → 401');
    closeServers();
  });

  it('full flow: signup → login → create prop account', async () => {
    const email = 'flow-' + crypto.randomBytes(4).toString('hex') + '@pp-test.local';
    const pw = 'FlowPass123!';
    await createServers();

    const signup = await authReq('POST', '/api/v1/auth/signup', { email, password: pw });
    assert.ok(signup.status === 200 || signup.status === 201, 'signup');

    const login = await authReq('POST', '/api/v1/auth/login', { email, password: pw });
    assert.ok(login.body && login.body.session, 'login');
    const token = login.body.session.access_token;

    const created = await accountReq('POST', '/api/v1/accounts', {
      platform: 'mt5', broker: 'Apex', account_type: 'prop',
      firm_pack_id: 'apex-50k-eod-eval', market: 'futures',
    }, token);
    assert.ok(created.body && created.body.id, 'account created');
    assert.strictEqual(created.body.account_type, 'prop');

    // Cleanup: delete test account
    await accountReq('DELETE', '/api/v1/accounts/' + created.body.id, null, token);
    closeServers();
  });
});
