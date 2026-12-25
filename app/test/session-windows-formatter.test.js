// node --test test/session-windows-formatter.test.js
// G5 soak profile (2026-11-18): tzOffsetMinutes built a new Intl.DateTimeFormat on every call, and getActiveRules()
// resolves the session windows on every call, many times a broker poll. One formatter per zone, same answers.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('one Intl.DateTimeFormat per time zone, whatever the number of calls', () => {
  const Real = Intl.DateTimeFormat;
  let built = 0;
  Intl.DateTimeFormat = function (...a) { built++; return new Real(...a); };
  try {
    delete require.cache[require.resolve('../session-windows')];
    const sw = require('../session-windows');
    const wins = [{ name: 'NY', tz: 'America/New_York', startLocal: '09:30', endLocal: '11:30' }, { name: 'London', tz: 'Europe/London', startLocal: '08:00', endLocal: '10:00' }];
    const t = Date.parse('2026-11-18T09:00:00Z');
    for (let i = 0; i < 50; i++) sw.resolveWindowsIST(wins, t + i * 60000);
    assert.ok(built <= 2, 'built ' + built + ' formatters for 2 zones');
  } finally {
    Intl.DateTimeFormat = Real;
    delete require.cache[require.resolve('../session-windows')];
  }
});

test('offsets unchanged across DST and zones', () => {
  const sw = require('../session-windows');
  const off = (tz, iso) => sw.tzOffsetMinutes(tz, Date.parse(iso));
  assert.equal(off('America/New_York', '2026-07-01T12:00:00Z'), -240);
  assert.equal(off('America/New_York', '2026-12-01T12:00:00Z'), -300);
  assert.equal(off('Europe/London', '2026-07-01T12:00:00Z'), 60);
  assert.equal(off('Asia/Kolkata', '2026-07-01T12:00:00Z'), 330);
});

test('NY 09:30 resolves to the same IST minute in summer and winter as before', () => {
  const sw = require('../session-windows');
  const w = [{ name: 'NY', tz: 'America/New_York', startLocal: '09:30', endLocal: '11:30' }];
  assert.equal(sw.resolveWindowsIST(w, Date.parse('2026-07-01T06:00:00Z'))[0].startMin, 19 * 60);      // 19:00 IST (EDT)
  assert.equal(sw.resolveWindowsIST(w, Date.parse('2026-12-01T06:00:00Z'))[0].startMin, 20 * 60);      // 20:00 IST (EST)
});
