'use strict';
// 2026-11-29: a chat chip the plan does not include (shown "· Elite") answers locally and never reaches the AI.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-chat.jsx'), 'utf8').replace(/\r\n/g, '\n');

test('locked chips are answered before any AI or Power of 3 call', () => {
  const sendAt = src.indexOf('const send=(x,modeOverride)=>');
  const guard = src.indexOf('lockedQ(lockName)', sendAt);
  const po3 = src.indexOf('runPo3()', sendAt);
  const chat = src.indexOf('window.PPLiveChat(hist', sendAt);
  assert.ok(sendAt > 0 && guard > sendAt, 'guard inside send');
  assert.ok(guard < po3 && guard < chat, 'guard runs before Power of 3 and before the AI');
  assert.match(src, /lockName=\{analyze:'Full analysis','4H bias':'4H bias',po3:'Power of 3'\}\[q\]/);
  assert.match(src.slice(guard, guard + 300), /is included on the Elite plan, not on this one/);
});
