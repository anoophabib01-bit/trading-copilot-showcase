'use strict';
// Feedback from inside the desk (Anoop, 2026-11-19): "add feedback in More which is connected to admin, and any
// feedback or issue reported by any user should be visible to admin/founder in text with the time and date it was
// given, and after the user gives the feedback acknowledge."
//
// Until this it was a stub: the button answered "Feedback not wired yet" and was hidden on a live desk.
// The load-bearing choice tested here: the acknowledgement shows the SERVER's timestamp, never the browser's, so
// what the trader is told and what the founder's list shows name the same moment.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('server.js');
const SHELL = read('renderer/design/ui_kits/payoutpartner/v2-shell.jsx');
const WS = read('renderer/design/ui_kits/payoutpartner/live-ws.js');
const ADAPTER = read('nt8-tool-adapter.js');
const repo = path.join(__dirname, '..', '..');
const BRIDGE = fs.readFileSync(path.join(repo, 'cloud/bridge/server.js'), 'utf8').replace(/\r\n/g, '\n');
const MIG = fs.readFileSync(path.join(repo, 'supabase/migrations/20261119130000_desk_feedback.sql'), 'utf8');
const ADMIN = fs.readFileSync(path.join(repo, 'website/admin-src/admin/admin.js'), 'utf8').replace(/\r\n/g, '\n');

test('Send feedback is in the More menu, on every desk — not an icon hidden when live', () => {
  // to the end of the items array, not to the first ] (the Rulebook entry has its own).
  const wide = SHELL.match(/VMenu label="⋯ More" items=\{\[[\s\S]*?\]\}\/>/)[0];
  assert.match(wide, /label:'Send feedback'/);
  // The old separate button was rendered only when NOT live, which is why a customer never saw it.
  assert.doesNotMatch(SHELL, /!window\.PP_LIVE&&<button onClick=\{onFeedback\}/);
  assert.doesNotMatch(SHELL, /window\.PP_LIVE\?\[\]:\[\{icon:'💬',label:'Send feedback'/);
});

test('the sheet really sends and no longer says it is not wired', () => {
  assert.doesNotMatch(SHELL, /notify\('🔒 Feedback not wired yet\.'\)/); // the stub's own call, not the comment recording it
  assert.match(SHELL, /window\.PPLiveAct\.sendFeedback\(kind,body,screen\|\|null\)/);
});

test('the acknowledgement names the date and time the SERVER recorded', () => {
  assert.match(SHELL, /setSent\(r&&r\.at\?r\.at:/);          // prefers the server's time
  assert.match(SHELL, /Sent to the PayoutPartner team on <b/); // and shows it to the trader
  assert.match(SHELL, /toLocaleString/);
});

test('a failed send keeps what the trader wrote and says it did not send', () => {
  assert.match(SHELL, /catch\(e=>setErr\(/);
  // The note is only cleared by success: `sent` gates the thank-you, `txt` is never reset on error.
  assert.doesNotMatch(SHELL, /catch\([^)]*\)=>\{?[^}]*setTxt\(''\)/);
});

test('the desk server forwards it and answers with the server time', () => {
  assert.match(SRC, /case 'feedback-send':/);
  assert.match(SRC, /mcpBridge\.sendFeedback\(/);
  assert.match(SRC, /type: 'feedback-result', reqId: msg\.reqId, ok: true, at: r\.at/);
  assert.match(SRC, /ok: false, error: e\.message/); // a failure is reported, not swallowed
});

test('the client action exists and rides the request/reply path', () => {
  assert.match(WS, /sendFeedback: function \(kind, message, screen\)/);
  assert.match(WS, /request\(\{ type: 'feedback-send'/);
});

test('the bridge carries the desk key, posts a BODY, and returns the stored time', () => {
  assert.match(BRIDGE, /function saveFeedbackRequest\(kind, message, context, env = ENV\)/);
  assert.match(BRIDGE, /rpc\/desk_save_feedback/);
  assert.match(BRIDGE, /p_key: env\.DESK_KEY/);
  assert.match(BRIDGE, /case '\/feedback':/);
  assert.match(BRIDGE, /json\(res, 200, \{ id: row\.id, at: row\.created_at \}\)/);
  // Feedback text runs to thousands of characters, so it must not go in a query string.
  assert.match(ADAPTER, /sendFeedback: \(f\) => call\('POST', '\/feedback', f\)/);
  assert.match(ADAPTER, /async function call\(method, route, body\)/);
});

test('the migration stores it on the existing feedback table, with its own timestamp', () => {
  assert.match(MIG, /alter table public\.feedback add column if not exists kind text/);
  assert.match(MIG, /create or replace function public\.desk_save_feedback\(p_key text, p_kind text, p_message text, p_context jsonb\)/);
  assert.match(MIG, /returns table \(id bigint, created_at timestamptz\)/);
  assert.match(MIG, /if u is null then raise exception 'bad desk key'/); // a bad key writes nothing
  assert.match(MIG, /perform public\.pp_require_admin\(\)/);             // the admin read is gated
  assert.match(MIG, /order by f\.created_at desc/);                      // newest first for the founder
  // Rollback, as R2 requires of every migration.
  assert.ok(fs.existsSync(path.join(repo, 'supabase/rollback/20261119130000_desk_feedback.down.sql')));
});

test('the founder sees each note with its email, kind and the time it was given', () => {
  assert.match(ADMIN, /rpc\('admin_feedback'/);
  assert.match(ADMIN, /\['desk', 'From the desk'\]/);
  assert.match(ADMIN, /new Date\(f\.created_at\)\.toLocaleString\(\)/);
  assert.match(ADMIN, /esc\(f\.message\)/);
});
