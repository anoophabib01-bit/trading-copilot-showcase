// The Rulebook's Save tells the truth about the cloud copy (R7 finding, 2026-11-23). An account never set up in
// My rules got 'no_account' from desk_save_rulebook; the desk only logged it and the screen said saved, so the trade
// warnings on Today stayed off and nobody knew why. Anoop, same day: "once i click save there should be a
// confirmation tick to indicate the save worked in all the accounts and all places that have save used".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const N = require('../rulebook-cloud-note');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const kit = (f) => read('renderer', 'design', 'ui_kits', 'payoutpartner', f);

test('a saved cloud copy, or a desk with no cloud copy, needs no note', () => {
  assert.equal(N.cloudNote('saved'), null);
  assert.equal(N.cloudNote(null), null);
  assert.equal(N.cloudNote(undefined), null);
});

test('each refusal is said in plain words, with what to do', () => {
  assert.match(N.cloudNote('no_account'), /^Saved on this desk\. Not saved to the cloud yet: the cloud does not know this account's size and drawdown/);
  assert.match(N.cloudNote('no_account'), /Pick this card's firm on its account card, or save the account once in My rules on payoutpartner\.co, then press Save rulebook here again\./);
  assert.match(N.cloudNote('other_desk'), /belongs to your other desk/);
  assert.match(N.cloudNote('not_live'), /trial or plan is not active/);
  assert.match(N.cloudNote('failed'), /could not be saved just now\. Press Save rulebook again in a minute\./);
  assert.match(N.cloudNote('something new'), /could not be saved just now/, 'an unknown answer is never shown as saved');
});

test('the notes only warn: no word about blocking or placing anything', () => {
  for (const r of ['no_account', 'other_desk', 'not_live', 'failed']) assert.doesNotMatch(N.cloudNote(r), /block|order|signal/i);
});

test('a push that never answers counts as not reached, and a rejection never escapes', async () => {
  assert.equal(await N.withTimeout(new Promise(() => {}), 20), 'failed');
  assert.equal(await N.withTimeout(Promise.reject(new Error('x')), 50), 'failed');
  assert.equal(await N.withTimeout(Promise.resolve('saved'), 50), 'saved');
  assert.equal(await N.withTimeout('no_account', 50), 'no_account');
});

test('the card sent to the cloud comes from the firm pack, or is not sent at all', () => {
  const ur = require('../user-rulebook');
  const fp = require('../firm-packs');
  assert.deepEqual(N.cardForCloud(fp.loadPack('apex-50k-eod-eval'), ur.drawdownDollars),
    { start_balance: 50000, max_drawdown: 2000, drawdown_type: 'eod_trailing', firm: 'Apex Trader Funding' });
  assert.deepEqual(N.cardForCloud(fp.loadPack('breakout-1step-classic-100k'), ur.drawdownDollars),
    { start_balance: 100000, max_drawdown: 6000, drawdown_type: 'static', firm: 'Breakout' }, 'a percent drawdown becomes dollars');
  assert.equal(N.cardForCloud(null, ur.drawdownDollars), null, 'no firm chosen on the card: nothing is guessed');
  assert.equal(N.cardForCloud({ accountSize: 50000 }, ur.drawdownDollars), null, 'no drawdown in the pack');
  assert.equal(N.cardForCloud({ drawdown: { amount: 2000 } }, ur.drawdownDollars), null, 'no account size');
  assert.equal(N.cardForCloud({ accountSize: 1000, drawdown: { amount: 2000 } }, ur.drawdownDollars), null, 'a drawdown larger than the account is not believed');
  assert.deepEqual(N.cardForCloud({ accountSize: 25000, drawdown: { amount: 1500, type: 'something-new' } }, ur.drawdownDollars),
    { start_balance: 25000, max_drawdown: 1500 }, 'an unknown drawdown type is left for the cloud default');
});

test('desk, bridge and cloud carry the card end to end, and an older cloud still gets the save', () => {
  const src = read('server.js');
  assert.match(src, /rulebookCloudNote\.cardForCloud\(cachedFirmPack\(\(loadConfig\(\) \|\| \{\}\)\.firmPackId\), userRulebook\.drawdownDollars\)/);
  assert.match(read('nt8-tool-adapter.js'), /saveRulebook: \(account, rulebook, card\) => call\('POST', '\/rulebook\?'/);
  const b = require('../../cloud/bridge/server.js');
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k', DESK_KEY: 'ppd_k' };
  const card = { start_balance: 100000, max_drawdown: 6000 };
  assert.deepEqual(JSON.parse(b.saveRulebookRequest('a', { dayStopUsd: 1 }, env, card)[1].body),
    { p_key: 'ppd_k', p_account: 'a', p_rulebook: { dayStopUsd: 1 }, p_card: card });
  assert.equal('p_card' in JSON.parse(b.saveRulebookRequest('a', {}, env)[1].body), false, 'no card: the same three-argument call as before');
  const bridge = fs.readFileSync(path.join(__dirname, '..', '..', 'cloud', 'bridge', 'server.js'), 'utf8');
  assert.match(bridge, /card && r\.status === 404 \? fetch\(\.\.\.saveRulebookRequest\(q\.get\('account'\) \|\| '', rb\)\) : r/);
});

test('the save answer waits for the cloud copy and carries its note', () => {
  const src = read('server.js');
  const push = src.slice(src.indexOf('function pushRulebookToServer() {'), src.indexOf('function rulebookSavedBroadcast('));
  assert.match(push, /lastRulebookPush = rulebookCloudNote\.withTimeout\(mcpBridge\.saveRulebook\(/);
  assert.match(push, /return lastRulebookPush;/);
  const save = src.slice(src.indexOf("case 'rulebook-save':"), src.indexOf("case 'rulebook-seen':"));
  assert.match(save, /Promise\.resolve\(r\.cloud\)\.then\(/);
  assert.match(save, /cloudNote: rulebookCloudNote\.cloudNote\(c\)/);
});

test('Save with nothing changed sends the cloud copy again', () => {
  const src = read('server.js');
  const again = src.slice(src.indexOf("case 'rulebook-resend':"), src.indexOf("case 'rulebook-save':"));
  assert.match(again, /CLOUD_DESK \? pushRulebookToServer\(\) : null/);
  assert.match(again, /type: 'rulebook-resend-result'/);
  assert.match(kit('live-ws.js'), /resendRulebook: function \(\) \{ return request\(\{ type: 'rulebook-resend' \}\); \}/);
  assert.match(kit('v3-rulebook.jsx'), /rb\.cloud&&window\.PPLiveAct\.resendRulebook/);
});

test('the Rulebook shows a tick when both copies are saved and the note when the cloud copy is missing', () => {
  const page = kit('v3-rulebook.jsx');
  assert.match(page, /notify\(r\.cloudNote\|\|\('✓ '\+rbSavedLine\(rb,r\)\),r\.cloudNote\?'warn':undefined\)/);
  assert.match(page, /Nothing changed\. ✓ Saved on this desk and in the cloud\./);
});
