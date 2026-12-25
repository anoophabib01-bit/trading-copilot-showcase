// node --test test/cloud-save-on-close.test.js
// Step 7 of the post-soak plan (2026-11-20): a cloud desk's state used to be saved only every 5 minutes, so a
// crash, an out-of-memory kill or a platform restart could lose a closed trade. It now saves within ~10 seconds
// of a trade or a day closing. Since E2 (2026-11-29) cloud/desk/saver.js does the saving (see below).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const ENTRY = fs.readFileSync(path.join(ROOT, 'cloud/desk/entry.sh'), 'utf8').replace(/\r\n/g, '\n');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const SAVER = fs.readFileSync(path.join(ROOT, 'cloud/desk/saver.js'), 'utf8').replace(/\r\n/g, '\n');

// E2 (2026-11-29): the shell loop that saved one tar every 5 minutes (~30 s after a close) became cloud/desk/saver.js,
// which saves each changed file within seconds and acts on the flag at once. Its behaviour (debounce, the flag forcing
// an upload, the fallback to the old tar timing when the desk-state function predates E2) is tested in
// cloud/desk/saver.test.js; here, only that the two ends are still wired together.
test('entry.sh runs the saver in a keyed desk, and on stop lets it finish (or saves one tar if it is not running)', () => {
  assert.match(ENTRY, /node \/desk\/saver\.js &\n\s+SAVER=\$!/);
  assert.match(ENTRY, /if kill -TERM "\$SAVER" 2>\/dev\/null; then wait "\$SAVER" 2>\/dev\/null \|\| true; else node \/desk\/state\.js save \|\| true; fi/);
  assert.doesNotMatch(ENTRY, /while sleep/, 'the old shell loop is gone');
});

test('the saver watches for the flag server.js drops, removes it, and keeps the old 30 s / 5 min timing as its fallback', () => {
  assert.match(SAVER, /const FLAG = '\.save-requested';/);
  assert.match(SAVER, /fs\.unlinkSync\(path\.join\(home, FLAG\)\)/);
  assert.match(SAVER, /tarMinMs: 30000, tarMaxMs: 300000/);
});

test('the desktop server only drops a flag — it still holds no key and calls no storage', () => {
  const fn = SERVER.slice(SERVER.indexOf('function requestStateSave('), SERVER.indexOf('\n}\n', SERVER.indexOf('function requestStateSave(')));
  assert.match(fn, /if \(!CLOUD_DESK\) return;/, 'a local desk keeps its own disk and has no saver');
  assert.match(fn, /atomicWrite\.writeAtomic\(SAVE_FLAG,/, 'atomic, like every other write in server.js');
  assert.doesNotMatch(fn, /DESK_KEY|desk-state|fetch\(/, 'no credential and no network from the customer-facing process');
  assert.match(ENTRY, /env -u SUPABASE_SERVICE_KEY -u DESK_KEY node server\.js/, 'and it is still started without the key');
});

test('both ends agree on where the flag is: $HOME is /data in the container', () => {
  assert.match(SERVER, /const SAVE_FLAG = path\.join\(process\.env\.HOME \|\| require\('os'\)\.homedir\(\), '\.save-requested'\);/);
  for (const f of ['cloud/desk/Dockerfile', 'cloud/desk/Dockerfile.railway']) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p)) assert.match(fs.readFileSync(p, 'utf8'), /HOME=\/data/, f + ' sets HOME=/data');
  }
});

test('a save is asked for when a trade is recorded and when a day closes — not on a re-roll of the same trade', () => {
  assert.match(SERVER, /if \(!recordUnchanged\) requestStateSave\('trade'\);/);
  assert.match(SERVER, /console\.log\('\[day-close\] closed '[^\n]*\n\s+requestStateSave\('day-close'\);/);
});
