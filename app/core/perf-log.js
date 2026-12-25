'use strict';
// 2026-11-01: a small stand-in for full tracing, which is too heavy for a one-user
// app. It says nothing while things are fast. It prints a [slow] line for a slow web
// request, and when the server itself stalls (a stall delays every guard and quote).
const { monitorEventLoopDelay } = require('perf_hooks');

const SLOW_REQUEST_MS = 500;
const STALL_MS = 200;

function redact(url) { return String(url).split('?')[0]; }

function trackRequest(req, res) {
  const start = process.hrtime.bigint();
  res.once('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (ms >= SLOW_REQUEST_MS) console.warn('[slow] ' + req.method + ' ' + redact(req.url) + ' took ' + Math.round(ms) + 'ms');
  });
}

function watchStalls() {
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const timer = setInterval(() => {
    const worst = delay.max / 1e6;
    delay.reset();
    if (worst >= STALL_MS) console.warn('[slow] server stalled for ' + Math.round(worst) + 'ms in the last minute');
  }, 60000);
  timer.unref();
}

module.exports = { trackRequest, watchStalls, redact };
