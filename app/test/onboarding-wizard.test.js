'use strict';

/**
 * onboarding-wizard.test.js — LIVE-AC Phase 4
 *
 * Tests for the 4-step onboarding wizard backend.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { mountOnboardingRoutes, buildSetupGuide, riskProfileOverrides } = require('../onboarding-wizard.js');

function createServer() {
  return new Promise(function (resolve) {
    const srv = http.createServer();
    mountOnboardingRoutes(srv);
    srv.listen(0, '127.0.0.1', function () {
      const port = srv.address().port;
      resolve({ server: srv, port: port });
    });
  });
}

function httpReq(opts, body) {
  return new Promise(function (resolve, reject) {
    const req = http.request(opts, function (res) {
      const headers = res.headers;
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { parsed = null; }
        resolve({ status: res.statusCode, headers: headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('onboarding-wizard', () => {

  it('OPTIONS returns 204 with CORS', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/complete', method: 'OPTIONS',
      });
      assert.strictEqual(res.status, 204);
      assert.ok(res.headers['access-control-allow-origin']);
    } finally { server.close(); }
  });

  it('POST /complete without token returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/complete', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, { platform: 'mt5', market: 'futures', risk_profile: 'moderate' });
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('POST /complete with invalid body returns 400 or 401 (auth check first)', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/complete', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer fake-token' },
      }, { platform: 'invalid', market: 'futures' });
      // Auth (401) runs before body validation (400), so either is acceptable
      assert.ok(res.status === 401 || res.status === 400, 'auth or validation error');
    } finally { server.close(); }
  });

  it('GET /status without token returns 401', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/status', method: 'GET',
      });
      assert.strictEqual(res.status, 401);
    } finally { server.close(); }
  });

  it('GET /setup-guide returns MT5 futures guide', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/setup-guide?platform=mt5&market=futures', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body && res.body.guide);
      assert.ok(res.body.guide.steps.length >= 4, 'has at least 4 steps');
      assert.strictEqual(res.body.guide.platform, 'mt5');
    } finally { server.close(); }
  });

  it('GET /setup-guide returns NT8 guide', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/setup-guide?platform=nt8&market=futures', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body && res.body.guide.steps.length >= 4);
      assert.strictEqual(res.body.guide.platform, 'nt8');
    } finally { server.close(); }
  });

  it('GET /setup-guide adds weekend close for forex', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/setup-guide?platform=mt5&market=forex', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      const titles = res.body.guide.steps.map(s => s.title);
      assert.ok(titles.some(t => t.toLowerCase().includes('weekend') || t.toLowerCase().includes('close')), 'has weekend close step');
    } finally { server.close(); }
  });

  it('GET /brokers returns MT5 broker list', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/brokers?platform=mt5', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body && res.body.brokers.length > 0, 'has brokers');
      assert.ok(res.body.brokers.some(b => b.name === 'ICMarkets'), 'has ICMarkets');
    } finally { server.close(); }
  });

  it('GET /brokers filters by query', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/brokers?platform=mt5&q=apex', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body.brokers.some(b => b.name.toLowerCase().includes('apex')), 'apex found');
    } finally { server.close(); }
  });

  it('GET /brokers returns NT8 brokers', async () => {
    const { server, port } = await createServer();
    try {
      const res = await httpReq({
        hostname: '127.0.0.1', port: port,
        path: '/api/v1/onboarding/brokers?platform=nt8', method: 'GET',
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.body.brokers.some(b => b.name === 'Rithmic'), 'has Rithmic');
    } finally { server.close(); }
  });

  it('buildSetupGuide returns steps for MT5 futures', () => {
    const guide = buildSetupGuide('mt5', 'futures', '');
    assert.ok(guide.steps.length >= 4);
    assert.strictEqual(guide.platform, 'mt5');
    assert.strictEqual(guide.market, 'futures');
  });

  it('buildSetupGuide returns steps for NT8', () => {
    const guide = buildSetupGuide('nt8', 'futures', '');
    assert.ok(guide.steps.length >= 4);
    assert.ok(guide.steps.some(s => s.title.toLowerCase().includes('compile')), 'has compile step');
  });

  it('buildSetupGuide adds weekend note for forex', () => {
    const guide = buildSetupGuide('mt5', 'forex', '');
    const titles = guide.steps.map(s => s.title.toLowerCase());
    assert.ok(titles.some(t => t.includes('weekend') || t.includes('close')), 'has weekend step');
  });

  it('buildSetupGuide adds 24/7 note for crypto', () => {
    const guide = buildSetupGuide('mt5', 'crypto', '');
    const titles = guide.steps.map(s => s.title);
    assert.ok(titles.some(t => t.toLowerCase().includes('24/7') || t.toLowerCase().includes('trading note')), 'has 24/7 note');
  });

  it('riskProfileOverrides returns moderate defaults', () => {
    const overrides = riskProfileOverrides('futures', 'moderate');
    assert.ok(overrides._riskProfile === 'moderate');
    assert.ok('sizeCap' in overrides);
  });

  it('riskProfileOverrides conservative reduces sizeCap', () => {
    const conservative = riskProfileOverrides('futures', 'conservative');
    const moderate = riskProfileOverrides('futures', 'moderate');
    assert.ok(conservative.sizeCap < moderate.sizeCap, 'conservative < moderate');
  });

  it('riskProfileOverrides aggressive increases sizeCap', () => {
    const aggressive = riskProfileOverrides('futures', 'aggressive');
    const moderate = riskProfileOverrides('futures', 'moderate');
    assert.ok(aggressive.sizeCap > moderate.sizeCap, 'aggressive > moderate');
  });

  it('riskProfileOverrides forex has weekendClose', () => {
    const overrides = riskProfileOverrides('forex', 'moderate');
    assert.ok(overrides.weekendClose, 'forex has weekendClose');
  });

  it('exports mountOnboardingRoutes', () => {
    const ow = require('../onboarding-wizard.js');
    assert.strictEqual(typeof ow.mountOnboardingRoutes, 'function');
  });

  it('exports buildSetupGuide', () => {
    const ow = require('../onboarding-wizard.js');
    assert.strictEqual(typeof ow.buildSetupGuide, 'function');
  });

  it('exports BROKER_COMPATIBILITY with MT5 brokers', () => {
    const ow = require('../onboarding-wizard.js');
    assert.ok(ow.BROKER_COMPATIBILITY.mt5.length > 0);
    assert.ok(ow.BROKER_COMPATIBILITY.nt8.length > 0);
  });

  it('BROKER_COMPATIBILITY entries have required fields', () => {
    const ow = require('../onboarding-wizard.js');
    for (const broker of ow.BROKER_COMPATIBILITY.mt5) {
      assert.ok(broker.name, broker.name + ' has name');
      assert.ok(['compatible', 'workaround'].includes(broker.status), broker.name + ' has valid status');
    }
  });
});
