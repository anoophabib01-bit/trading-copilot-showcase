'use strict';
// The pieces rulebook-carry.js needs on the desk and the page, pinned so a later edit cannot drop one silently.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const ui = (f) => read(path.join('renderer', 'design', 'ui_kits', 'payoutpartner', f));

test('the desk answers the copy and decline messages and asks once a day', () => {
  const s = read('server.js');
  assert.match(s, /case 'rulebook-copy':/);
  assert.match(s, /case 'rulebook-copy-decline':/);
  assert.match(s, /case 'rulebook-get':[\s\S]{0,300}askRulebookToday\(\)/);
  assert.match(s, /setInterval\(askRulebookToday, 60 \* 1000\)/);
  assert.match(s, /out\.copyOffer = rulebookCopyOffer\(\)/);
  assert.match(s, /res\.raw\.rulebook\.savedAt = Date\.now\(\)/);
});

test('the page shows the daily card with its buttons and the copy offer', () => {
  assert.match(ui('live-ws.js'), /case 'rulebook-daily': thread\(\{ id: m\.id, title: m\.title, tone: m\.tone \|\| 'info', buttons: m\.buttons/);
  assert.match(ui('live-ws.js'), /copyRulebook: function \(from\)/);
  assert.match(ui('live-ws.js'), /declineRulebookCopy: function \(\)/);
  const th = ui('v3-thread.jsx');
  for (const act of ['rulebook-keep', 'rulebook-open', 'rulebook-copy']) assert.ok(th.includes("b.act==='" + act + "'"), act);
  assert.match(ui('v3-rulebook.jsx'), /rb\.copyOffer&&<RBCopyOffer/);
  assert.match(ui('Workspace live.html'), /window\.PPOpenRulebook=\(\)=>setRbPop\(true\)/);
});
