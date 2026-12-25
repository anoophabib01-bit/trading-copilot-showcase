// Stage 2 (2026-11-29): the cloud desk is the main screen of www.payoutpartner.co/app, inside an iframe.
// desk-frame.js decides when Full screen is the browser's own full screen, and makes Copy honest about failure.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const F = require('../renderer/design/ui_kits/payoutpartner/desk-frame.js');
const KIT = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');

test('framed or cloud uses real full screen; the owner\'s local desk (top window, not cloud) does not', () => {
  const top = {}; top.self = top; top.top = top;
  assert.equal(F.inFrame(top), false);
  assert.equal(F.useReal(top), false);
  assert.equal(F.useReal(Object.assign({}, top, { self: top, top, PP_CLOUD: true })), true);
  const framed = { self: {}, top: {} };
  assert.equal(F.inFrame(framed), true);
  assert.equal(F.useReal(framed), true);
  const blocked = { self: {} }; Object.defineProperty(blocked, 'top', { get() { throw new Error('cross-origin'); } });
  assert.equal(F.inFrame(blocked), true, 'a parent that refuses the check is a frame');
});

function fakeDoc(rq) {
  const ev = {};
  const d = {
    fullscreenEnabled: true, fullscreenElement: null,
    documentElement: { requestFullscreen: rq },
    addEventListener: (k, f) => { (ev[k] = ev[k] || []).push(f); },
    removeEventListener: (k, f) => { ev[k] = (ev[k] || []).filter((x) => x !== f); },
    exitFullscreen() { d.exited = true; d.fullscreenElement = null; return Promise.resolve(); },
    fire: (k) => (ev[k] || []).forEach((f) => f()),
  };
  return d;
}

test('enter resolves true when granted and false when refused, missing or disabled', async () => {
  const ok = fakeDoc(function () { ok.fullscreenElement = this; return Promise.resolve(); });
  assert.equal(await F.enter(ok), true);
  assert.equal(F.isOn(ok), true);
  assert.equal(await F.enter(fakeDoc(() => Promise.reject(new Error('Permissions check failed')))), false);
  assert.equal(await F.enter(fakeDoc(() => { throw new Error('no'); })), false);
  assert.equal(await F.enter(fakeDoc(undefined)), false);
  const off = fakeDoc(() => Promise.resolve()); off.fullscreenEnabled = false;
  assert.equal(await F.enter(off), false, 'a frame without allow="fullscreen" reports fullscreenEnabled false');
});

test('exit only leaves when in full screen, and onChange reports both ways', async () => {
  const d = fakeDoc(() => Promise.resolve());
  await F.exit(d); assert.equal(d.exited, undefined);
  const seen = [];
  const stop = F.onChange(d, (on) => seen.push(on));
  d.fullscreenElement = {}; d.fire('fullscreenchange');
  await F.exit(d); d.fire('fullscreenchange');
  assert.equal(d.exited, true);
  assert.deepEqual(seen, [true, false]);
  stop(); d.fire('fullscreenchange');
  assert.deepEqual(seen, [true, false], 'stopped listening');
});

function copyDoc(execOk) {
  return { body: { appendChild() {}, removeChild() {} }, createElement: () => ({ style: {}, setAttribute() {}, select() {} }), execCommand: () => execOk };
}

test('copy is true only when the text reached the clipboard', async () => {
  let got = null;
  assert.equal(await F.copy(20419.25, { navigator: { clipboard: { writeText: (t) => { got = t; return Promise.resolve(); } } }, document: copyDoc(false) }), true);
  assert.equal(got, '20419.25');
  const refused = { clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) } };
  assert.equal(await F.copy('1', { navigator: refused, document: copyDoc(false) }), false, 'a refused copy must not say copied');
  assert.equal(await F.copy('1', { navigator: refused, document: copyDoc(true) }), true, 'the old route still copies');
  assert.equal(await F.copy('1', { navigator: {}, document: copyDoc(false) }), false);
});

test('the desk page loads desk-frame.js before its components and wires Full screen through it', () => {
  const html = fs.readFileSync(path.join(KIT, 'Workspace live.html'), 'utf8');
  const at = html.indexOf('src="desk-frame.js"');
  assert.ok(at > 0, 'Workspace live.html loads desk-frame.js');
  assert.ok(at < html.indexOf('v2-shell.jsx'), 'before the components that call it');
  assert.ok(html.includes('onFull={goFull}'), 'the top bar Full screen goes through goFull');
  assert.ok(/FR=window\.PPDeskFrame/.test(html) && /FR\.onChange\(document/.test(html), 'leaving browser full screen (Esc) brings the panels back');
  assert.ok(html.includes('Leave full screen'), 'a visible way out while the top bar is hidden');
});

test('both Copy buttons go through PPDeskFrame.copy, so a refused copy is never reported as copied', () => {
  for (const f of ['v2-left.jsx', 'v3-levels.jsx']) {
    const src = fs.readFileSync(path.join(KIT, f), 'utf8');
    assert.ok(!/navigator\.clipboard\.writeText/.test(src), f + ' has no bare writeText');
    assert.ok(/PPDeskFrame\.copy\(/.test(src), f + ' uses PPDeskFrame.copy');
  }
});
