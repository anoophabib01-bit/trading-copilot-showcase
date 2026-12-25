'use strict';
// Voice controls on the v3 desk (2026-11-17). Anoop: "the voice starts but does not stop if i click it again. if i
// click the voice twice they overlap." Read aloud was disabled while playing (so it could not be stopped) and kept its
// state per component (so a re-render freed the button and a second click started a second voice). The mic made a new
// recognizer on every click. These run the real components' logic in a small fake DOM.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Babel = require('../renderer/design/vendor/babel.min.js');

const KIT = path.join(__dirname, '../renderer/design/ui_kits/payoutpartner');
const src = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');

// Pull one top-level `function Name(...)` (and the `const ppSpeech…` lines before it, for Read aloud) out of a file.
function extract(file, startMarker, endMarker) {
  const s = src(file);
  const a = s.indexOf(startMarker), b = s.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `${startMarker} not found in ${file}`);
  return s.slice(a, b);
}

// A tiny React stand-in: state persists across calls of render() for one mounted component.
function mount(renderFn) {
  const states = [], effects = [];
  let i = 0;
  const React = {
    useState: (init) => { const k = i++; if (!(k in states)) states[k] = init; return [states[k], (v) => { states[k] = typeof v === 'function' ? v(states[k]) : v; }]; },
    useRef: (init) => { const k = i++; if (!(k in states)) states[k] = { current: init }; return states[k]; },
    useEffect: (fn) => { const k = i++; if (!(k in states)) { states[k] = true; effects.push(fn()); } },
  };
  const render = () => { i = 0; return renderFn(React); };
  return { render, unmount: () => effects.forEach((f) => typeof f === 'function' && f()) };
}

function transform(code) {
  // createElement → plain object so the test can read props.
  return Babel.transform(code, { presets: [['react', { pragma: 'h' }]] }).code;
}

test('Read aloud: a second click stops the voice, and two buttons can never play two voices', async () => {
  const code = transform(extract('v3-real.jsx', 'const ppSpeech=', 'function PPChatHistory'));
  const played = [];
  class FakeAudio { constructor(u) { this.u = u; this.paused = false; played.push(this); } play() { return Promise.resolve(); } pause() { this.paused = true; } }
  let resolveAsk;
  const window = {};
  const make = (React) => new Function('window', 'React', 'h', 'ppAsk', 'Audio', 'v2', code + '\nreturn PPReadAloud;')(
    window, React, (t, p, ...c) => ({ t, p: p || {}, c }), () => new Promise((r) => { resolveAsk = r; }), FakeAudio, { chip: {} });

  let A; const ma = mount((R) => (A = A || make(R))({ text: 'hello', notify: () => {} }));
  let B; const mb = mount((R) => (B = B || make(R))({ text: 'hello', notify: () => {} }));

  let btn = ma.render();
  assert.strictEqual(btn.p.disabled, false);
  btn.p.onClick();                                   // start
  assert.match(String(ma.render().c[0]), /Stop/, 'button turns into Stop while reading');
  assert.match(String(mb.render().c[0]), /Stop/, 'every Read aloud button on the page knows a voice is on');
  assert.strictEqual(ma.render().p.disabled, false, 'never disabled while reading, so it can be stopped');

  mb.render().p.onClick();                           // click the OTHER button: must stop, not start a second voice
  resolveAsk({ clips: ['AAA'], mime: 'audio/mpeg' }); // the first request answers after Stop
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(played.length, 0, 'an answer that arrives after Stop is dropped');
  assert.match(String(ma.render().c[0]), /Read aloud/);

  ma.render().p.onClick();                           // start again and let it play
  resolveAsk({ clips: ['AAA', 'BBB'], mime: 'audio/mpeg' });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(played.length, 1);
  ma.render().p.onClick();                           // stop mid-clip
  assert.strictEqual(played[0].paused, true, 'Stop pauses the clip that is playing');
  played[0].onended();                               // a late "ended" must not start the next clip
  assert.strictEqual(played.length, 1);
  ma.unmount(); mb.unmount();
});

test('Mic: a second click stops listening instead of starting another listener', () => {

  const code = transform('function Mic(notify,send,setV){' + extract('v3-chat.jsx', '  const [listening,setListening]', "notify('⚠ Voice could not start — try again.');}};") + "notify('⚠ Voice could not start — try again.');}};" + 'return {listening,micClick};}');
  const made = [];
  class SR { constructor() { made.push(this); this.aborted = false; } start() {} abort() { this.aborted = true; if (this.onerror) this.onerror({ error: 'aborted' }); if (this.onend) this.onend(); } }
  const notes = [];
  const window = { webkitSpeechRecognition: SR };
  let Mic; const m = mount((R) => (Mic = Mic || new Function('window', 'React', 'h', code + '\nreturn Mic;')(window, R, () => null))((n) => notes.push(n), () => {}, () => {}));

  let st = m.render();
  st.micClick();
  st = m.render();
  assert.strictEqual(st.listening, true);
  st.micClick();                                     // second click
  st = m.render();
  assert.strictEqual(made.length, 1, 'no second listener');
  assert.strictEqual(made[0].aborted, true, 'the first listener is stopped');
  assert.strictEqual(st.listening, false);
  assert.deepStrictEqual(notes, [], 'stopping on purpose is not reported as an error');
  st.micClick();                                     // and it can start again afterwards
  assert.strictEqual(made.length, 2);
  m.unmount();
  assert.strictEqual(made[1].aborted, true, 'leaving the chat stops the mic');
});
