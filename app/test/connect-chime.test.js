// Connected chime + bold status line (Anoop, R7 2026-11-23): "the connected/disconnect in red and green is something
// user has to look at so make the font thicker and when connected give a hint with sound too that it is connected."
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const C = require('../renderer/design/ui_kits/payoutpartner/connect-chime.js');

const UI = path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const view = (...states) => ({ cards: states.map(([id, nt]) => ({ id, nt })) });

test('the first view only sets the baseline: opening or reloading the desk never chimes', () => {
  assert.deepEqual(C.newlyConnected(null, view(['a', 'connected'], ['b', 'connected'])), []);
});

test('a card that goes from not connected (or missing) to connected is reported', () => {
  assert.deepEqual(C.newlyConnected(view(['a', 'no-connection'], ['b', 'missing']), view(['a', 'connected'], ['b', 'connected'])), ['a', 'b']);
});

test('staying connected, or going the other way, is not reported', () => {
  assert.deepEqual(C.newlyConnected(view(['a', 'connected']), view(['a', 'connected'])), []);
  assert.deepEqual(C.newlyConnected(view(['a', 'connected']), view(['a', 'no-connection'])), []);
});

test('a card added already connected counts as a new connection', () => {
  assert.deepEqual(C.newlyConnected(view(['a', 'connected']), view(['a', 'connected'], ['b', 'connected'])), ['b']);
});

test('observe keeps the last view and ignores an empty radar', () => {
  assert.deepEqual(C.observe(view(['a', 'missing'])), []);          // baseline
  assert.deepEqual(C.observe({ none: true }), []);                   // ignored, baseline kept
  assert.deepEqual(C.observe(view(['a', 'connected'])), ['a']);      // no AudioContext in node: reported, silently no sound
  assert.deepEqual(C.observe(view(['a', 'connected'])), []);
});

test('the page loads the chime before live-ws.js, and both radar paths feed it', () => {
  const html = read('Workspace live.html');
  const at = html.indexOf('<script src="connect-chime.js"></script>');
  assert.ok(at > 0 && at < html.indexOf('<script src="live-ws.js"></script>'));
  const ws = read('live-ws.js');
  assert.match(ws, /window\.PP_RADAR = r; if \(window\.PPConnectChime\) window\.PPConnectChime\.observe\(r\);/);
  assert.match(ws, /case 'account-radar': if \(!m\.none\) \{ window\.PP_RADAR = m; if \(window\.PPConnectChime\) window\.PPConnectChime\.observe\(m\);/);
});

test('the card status line (connected / not connected / missing) is bold', () => {
  assert.match(read('v3-accounts.jsx'), /const line=\(color,text\)=><div style=\{\{fontSize:13,fontWeight:700,color,lineHeight:1\.4\}\}>/);
});
