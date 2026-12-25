'use strict';
// Loads the desk page's Tier-1 guardrail block (renderer/app.js, the IIFE that starts with GKEY) in a vm sandbox
// with stubbed DOM and storage, and returns hooks to drive it: feed(data) = one tv-broker-account message,
// rules(r), news(status), render(); and what it said: banners[], state(), hud().
const fs = require('fs');
const vm = require('vm');
module.exports = function makeGuardrail(appJsPath, rules, extra = {}) {
  const src = fs.readFileSync(appJsPath, 'utf8').replace(/\r\n/g, '\n');
  const start = src.indexOf("(function () {\n  const GKEY = 'copilot_guardrail_v1'");
  if (start < 0) throw new Error('guardrail block not found');
  const end = src.indexOf('\n})();', start) + '\n})();'.length;
  const block = src.slice(start, end);
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) els.set(id, { id, textContent: '', className: '', innerHTML: '', value: '', style: {}, dataset: {}, hidden: false,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, addEventListener() {}, setAttribute() {},
      querySelector: () => null, querySelectorAll: () => [], remove() {}, focus() {}, onclick: null });
    return els.get(id);
  };
  const store = new Map();
  const banners = [], systemMsgs = [], api = {};
  const ctx = {
    console, Date, Math, JSON, Number, String, Array, Object, Promise, Set, Map, isFinite, parseFloat, parseInt, RegExp, Error,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { readyState: 'complete', getElementById: (id) => (id === 'gr-hud' && !els.has(id) ? null : el(id)), createElement: (t) => el('__new_' + t + '_' + els.size),
      body: { appendChild(n) { if (n && n.id) els.set(n.id, n); } }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    showAlertBanner: (t, c) => banners.push([c, t]),
    addSystemMessage: (t) => systemMsgs.push(t),
    getRules: () => ctx.__rules,
    money: (n) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'),
    mmss: (ms) => Math.floor(ms / 60000) + ':' + String(Math.floor((ms % 60000) / 1000)).padStart(2, '0'),
    confirm: () => true, prompt: () => null, alert() {},
    isViewOnlySlot: () => false, acctRead: (k) => (store.has(k) ? store.get(k) : null), SizeWords: { plural: () => 'contracts', sizeStep: () => 1, singular: () => 'contract' },
    state: { account: {}, news: null, sessions: [] },
    __rules: rules,
    ...extra,
  };
  ctx.window = ctx;
  ctx.RULES = rules;
  ctx.api = new Proxy({}, { get: (t, k) => (typeof k === 'string' && k.startsWith('on') ? (cb) => { api[k] = cb; } : () => Promise.resolve(null)) });
  vm.createContext(ctx);
  vm.runInContext(block, ctx, { filename: 'renderer/app.js#guardrail' });
  return {
    ctx, banners, systemMsgs, api,
    feed: (data) => api.onTvBrokerAccount(data),
    rules: (r) => { ctx.__rules = r; ctx.RULES = r; api.onRules && api.onRules(r); },
    news: (st) => ctx.grNews(st),
    render: () => ctx.grRender && ctx.grRender(),
    hud: () => el('gr-state').textContent,
    state: () => JSON.parse(store.get('copilot_guardrail_v1') || 'null'),
  };
};
