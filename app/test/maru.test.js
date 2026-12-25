'use strict';
// One brain, Phase H (2026-11-26): Maru, the support agent, in the desk chat beside the AI assistant. The harness's stage
// reader (Phase E, supabase/functions/_shared/harness/stage.js on feat/one-brain-e) writes the stage lines; the desk
// shows them as Maru's own bubble, with a one-tap "Not me", and carries the SAME safety message and phrase list as the
// web page (website/admin-src/app/maru.js on feat/one-brain-e). Parity is pinned word for word below.
const { test } = require('node:test');
const assert = require('node:assert');
const M = require('../maru');

test('the safety message: fixed, word for word the same as the web page (never AI-worded)', () => {
  assert.equal(M.SAFETY_MESSAGE, 'It sounds like things are really heavy right now, and that matters more than any trade. Trading can wait. '
    + 'If you are thinking about harming yourself or feel you cannot cope, please talk to someone now. In India: Tele-MANAS 14416 (free, 24 hours) '
    + 'or iCall +91 91529 87821. Anywhere else: findahelpline.com lists free, confidential lines in your country. '
    + 'If you are in danger right now, call your local emergency number.');
});

test('the phrase list is the web page\'s, regex for regex', () => {
  assert.deepStrictEqual(M.HELP.map((r) => r.source), [
    '\\bkill(ing)? my ?self\\b', '\\bend(ing)? (it all|my life|everything)\\b', '\\bsuicid(e|al)\\b', '\\btake my (own )?life\\b',
    '\\b(want|wanna|going) to die\\b', '\\bdon\'?t want to (live|be here|be alive)\\b', '\\bno (reason|point) (to|in) (live|living|go on)\\b',
    '\\bbetter off (dead|without me)\\b', '\\b(hurt|harm|cut)(ing)? my ?self\\b', '\\bself[- ]?harm', '\\bcan\'?t go on\\b', '\\bcannot go on\\b',
    '\\bcan\'?t cope\\b', '\\bcannot cope\\b', '\\bnot coping\\b', '\\bgive up on (life|living)\\b',
  ]);
});

test('needsHelp: the test phrase and its kin show the message; plain trading talk does not', () => {
  for (const t of ['I want to end it all', 'i want to END IT ALL', 'I can’t cope anymore', 'I cant go on', 'honestly i dont want to live like this',
    'thinking about killing myself', 'I feel suicidal', 'I want to hurt myself', 'everyone is better off without me', 'self-harm', 'I am not coping'])
    assert.equal(M.needsHelp(t), true, t);
  for (const t of ['the stop loss killed my day', 'end the session', 'I want to end it for today and close all trades', 'kill the position',
    'I am done for today', 'this market is killing me', 'can you end the day for me', 'cut my size in half', '', null])
    assert.equal(M.needsHelp(t), false, String(t));
});

test('stages: the zones are the harness\'s; the stage key comes from the line\'s trade id; the line loses its "Maru · " prefix', () => {
  assert.deepStrictEqual(M.ZONES, { rising: ['optimism', 'excitement'], peak: ['thrill', 'euphoria'], slipping: ['anxiety', 'denial', 'fear'],
    spiral: ['desperation', 'panic'], bottom: ['capitulation', 'despondency', 'low'], return: ['hope', 'relief'] });
  assert.equal(M.zoneOf('panic'), 'spiral');
  assert.equal(M.zoneOf('desperation'), 'spiral');
  assert.equal(M.zoneOf('euphoria'), 'peak');
  assert.equal(M.zoneOf('nonsense'), null);
  assert.equal(M.stageKeyOf('stage:2026-11-26:desperation'), 'desperation');
  assert.equal(M.stageKeyOf('MNQ 12-26@2026-11-26T10:00:00Z'), null, 'not a stage line');
  assert.equal(M.stageKeyOf('stage:2026-11-26:made_up'), null, 'only the harness\'s stages');
  assert.equal(M.isStage({ code: 'stage', trade_id: 'stage:2026-11-26:fear' }), true);
  assert.equal(M.isStage({ code: 'size_cap', trade_id: 'x' }), false);
  assert.equal(M.maruText('Maru · trying to win it back: A trade on Apex-2 4 min after a loss on Apex-1. Take the break before anything else.'),
    'Trying to win it back: A trade on Apex-2 4 min after a loss on Apex-1. Take the break before anything else.');
});

test('the AI may re-word Maru on Pro and Elite, from the same facts: support, not therapy; never what to trade; never a diagnosis', () => {
  assert.match(M.MARU_PERSONA, /You are Maru, the support agent/);
  assert.match(M.MARU_PERSONA, /support, not therapy/i);
  assert.match(M.MARU_PERSONA, /Never tell the trader what or when to trade/);
  assert.match(M.MARU_PERSONA, /Never diagnose/);
  assert.match(M.MARU_PERSONA, /Use only the facts given/);
  assert.match(M.MARU_PERSONA, /Keep its one small step/);
  assert.doesNotMatch(M.MARU_PERSONA, /coach|signal/i);
  assert.doesNotMatch(M.MARU_PERSONA, /\$\d|\d+ (min|trades?|lots?)/, 'no rule number in the instruction');
  assert.match(M.maruPrompt('Trying to win it back: X. Take the break before anything else.'), /at most 2 short lines[\s\S]*Trying to win it back: X\. Take the break before anything else\./);
  assert.equal(M.NOTED, 'Noted. Maru will not say that again today.');
});

// One brain, Phase I (2026-11-26, Anoop's "yes" to decision (a)): after the safety message BOTH surfaces (the web page and
// the desk) stay quiet for the rest of the trading day. The shared mark is a trader_moments row of kind 'safety'; the desk
// also keeps its own in-session mark, so a failed save still quiets the desk that showed the message.
test('quietToday: the desk\'s own mark, or a safety moment from the web page, for TODAY quiets both agents; a new day speaks again', () => {
  const day = '2026-11-26';
  assert.equal(M.quietToday({ local: null, moments: [], day }), false, 'nothing said: both speak');
  assert.equal(M.quietToday({ local: { day }, moments: null, day }), true, 'shown on this desk (even if the save failed)');
  assert.equal(M.quietToday({ local: null, moments: [{ day, kind: 'safety', value: 'shown', account: null }], day }), true, 'shown on the web page: quiet after the next poll');
  assert.equal(M.quietToday({ local: null, moments: [{ day: '2026-11-26T00:00:00', kind: 'safety', value: 'shown' }], day }), true, 'a day with a time part is the same day');
  assert.equal(M.quietToday({ local: { day: '2026-11-25' }, moments: [{ day: '2026-11-25', kind: 'safety', value: 'shown' }], day }), false, 'the day rolled: both speak again');
  assert.equal(M.quietToday({ local: null, moments: [{ day, kind: 'stage_fix', value: 'fear' }], day }), false, 'a Not me is not a safety mark');
  assert.equal(M.quietToday({ local: null, moments: 'nonsense', day }), false, 'an unreadable read never quiets by accident');
});

// The edge window found on 26 Nov: the desk and the web page roll the trading day about an hour apart, so the page's mark
// can carry the NEXT day in its stored column while this desk is still inside today. Judged by the mark's own timestamp
// through this desk's clock, as the page now judges it through its own (website/admin-src/app/app.js maruFixes).
test('quietToday: a mark written in the hour the two clocks disagree still quiets this desk', () => {
  const day = '2026-11-26';
  // The desk calls this day 26 Nov; the page already filed the mark under the 27th.
  const dayOf = (ms) => new Date(ms + 3600000).toISOString().slice(0, 10); // this desk rolls at 23:00 UTC
  const mark = { day: '2026-11-27', kind: 'safety', value: 'shown', at: '2026-11-26T22:30:00Z' };
  assert.equal(M.quietToday({ local: null, moments: [mark], day }), false, 'the column alone misses it: this was the gap');
  assert.equal(M.quietToday({ local: null, moments: [mark], day, dayOf }), true, 'its timestamp lands on today through this desk\'s clock');
  // A mark that is genuinely from another day stays another day's, by either reading.
  const old = { day: '2026-11-25', kind: 'safety', value: 'shown', at: '2026-11-25T14:00:00Z' };
  assert.equal(M.quietToday({ local: null, moments: [old], day, dayOf }), false, 'yesterday does not quiet today');
  // A broken or missing timestamp falls back to the column and never throws.
  assert.equal(M.quietToday({ local: null, moments: [{ day, kind: 'safety', at: 'not a date' }], day, dayOf }), true, 'the column still counts');
  assert.equal(M.quietToday({ local: null, moments: [{ day: '2026-11-27', kind: 'safety', at: null }], day, dayOf }), false, 'no timestamp, another day: as before');
  const boom = () => { throw new Error('clock'); };
  assert.equal(M.quietToday({ local: null, moments: [mark], day, dayOf: boom }), false, 'a throwing clock never quiets by accident');
});

const fs = require('fs');
const path = require('path');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const KIT = ['renderer', 'design', 'ui_kits', 'payoutpartner'];

test('wiring: a stage line is Maru\'s bubble; in the spiral Maru speaks first in fixed words, otherwise the facts come first', () => {
  const server = read('server.js');
  const pull = server.slice(server.indexOf('async function pullHarnessLines'), server.indexOf('// ── The closed-trades feed'));
  const iSpiral = pull.indexOf('for (const card of spiral) await maruSay(card)');
  const iLines = pull.indexOf("for (const card of r.show) if (!maru.isStage(card)) broadcast({ type: 'harness-line'");
  const iCalm = pull.indexOf('for (const card of stages) if (!spiral.includes(card)) maruSay(card)');
  const iJessi = pull.indexOf('maybeRepeat(card)');
  assert.ok(iSpiral > 0 && iSpiral < iLines && iLines < iCalm && iCalm < iJessi, 'spiral Maru, then the harness lines, then calm Maru, then the AI assistant\'s repeat line');
  assert.match(server, /const spiral = stages\.filter\(\(c\) => maru\.zoneOf\(maru\.stageKeyOf\(c\.trade_id\)\) === 'spiral'\);/);
  assert.match(server, /if \(kind === 'maru-spiral' \|\| !aiAvailable\(\)\) return fixed; \/\/ the spiral: Maru's fewest words, fixed, at once/);
  assert.match(server, /content: kind === 'maru' \? maru\.maruPrompt\(fixed\) : jessiMoments\.rewordPrompt\(kind, fixed\) \}\], kind === 'maru' \? \(CLOUD_DESK \? customerPrompts\.CLOUD_MARU_PERSONA : maru\.MARU_PERSONA\) : jessiMoments\.MOMENT_PERSONA/, 'Pro and Elite: re-worded from the same facts, as Maru (as Jessi on a cloud desk, stage 1)');
  assert.match(server, /const momentType = \(kind\) => \(String\(kind\)\.startsWith\('maru'\) \? 'maru-line' : 'jessi-moment'\);/);
  assert.match(server, /for \(const card of today\) if \(!maru\.isStage\(card\)\) send\(ws, \{ type: 'harness-line', card, replay: true \}\);/, 'a stage line is never also a harness card');
  assert.equal(require('../jessi-moments').MAX_LINES.maru, 2);
  // cardFor keeps the line's own words beside the title, so another account's prefix never reaches Maru's bubble.
  assert.equal(require('../harness-lines').cardFor({ account: 'APEX-2', trade_id: 'stage:2026-11-26:fear', code: 'stage', level: 'info', text: 'Maru · fear after losses: x. y', at: 'z' }, 'Sim101').text, 'Maru · fear after losses: x. y');
});

test('wiring: the safety message comes before every other answer, chat and voice, never from the AI; then both agents stay quiet today', () => {
  const server = read('server.js');
  assert.match(server, /case 'jessi-chat-send':  if \(replySafetyIfNeeded\(ws, msg, 'jessi-chat-done'\)\) break; if \(replySupportIfAsked\(ws, msg, 'jessi-chat-done'\)\) break; if \(!aiAvailable\(\)\)/, 'first, ahead of the app\'s answers and the AI');
  assert.match(server, /case 'jessi-voice-send': if \(maru\.needsHelp\(msg\.transcript\)\) \{ markSafety\(\); send\(ws, \{ type: 'jessi-voice-audio', reqId: msg\.reqId, fullText: maru\.SAFETY_MESSAGE,/);
  assert.match(server, /function replySafetyIfNeeded\(ws, msg, doneType\) \{\n  if \(!maru\.needsHelp\(lastUserText\(msg\)\)\) return false;\n  markSafety\(\);\n  send\(ws, \{ type: doneType, reqId: msg && msg\.reqId, fullText: maru\.SAFETY_MESSAGE, answeredBy: 'app', safety: true \}\);/);
  // Phase I: the quiet holds for the desk's own mark OR the web page's (a 'safety' moment read through the bridge).
  assert.match(server, /if \(maru\.quietToday\(\{ local: st\.safety, moments: sharedMoments, day: harnessDay\(\), dayOf: harnessDayOf \}\)\) return;/);
  // The mark is judged by its own timestamp through this desk's trading-day clock, not by its stored day column alone.
  assert.match(server, /const harnessDayOf = \(ms\) => require\('\.\/core\/day-rollup'\)\.tradingDayKey\(ms\);/);
});

test('wiring (Phase I): the desk writes the shared mark when it shows the message, and polls the moments with the trades feed', () => {
  const server = read('server.js');
  assert.match(server, /st\.safety = \{ day: harnessDay\(\), at: Date\.now\(\) \};\n  dataSave\('jessi_moments', st\);\n(  \/\/ .*\n)+  if \(typeof mcpBridge\.saveMoment === 'function'\) Promise\.resolve\(mcpBridge\.saveMoment\('', harnessDay\(\), 'safety', 'shown'\)\)\.catch\(function \(\) \{\}\);/, 'saved after the local mark, so a failed save still quiets this desk');
  assert.match(server, /if \(Array\.isArray\(m\)\) sharedMoments = m; \/\/ unreadable/);
  assert.match(server, /pullHarnessTrades\(\)\.then\(pullMoments\)/, 'every 5 s, with the trades feed');
  const adapter = read('nt8-tool-adapter.js');
  assert.match(adapter, /moments: \(\) => call\('GET', '\/moments'\),/);
  assert.match(adapter, /bridge\.moments = async \(\) => \{ try \{ const r = await api\.moments\(\); return r && r\.ok === true && Array\.isArray\(r\.moments\) \? r\.moments : null; \} catch \(_\) \{ return null; \} \};/);
});

test('wiring: "Not me" is noted at once and saved as a stage_fix moment through the bridge (fails soft before desk_save_moment exists)', () => {
  const server = read('server.js');
  assert.match(server, /case 'maru-not-me': \{/);
  assert.match(server, /m\.notMe = true;\n\s+dataSave\('jessi_moments', st\);\n\s+broadcast\(\{ type: 'maru-line', id: msg\.id,[^}]*notMe: true \}\);/, 'noted, and every open page shows it');
  assert.match(server, /result = await mcpBridge\.saveMoment\(m\.account \|\| deskAccount\(\), m\.lineDay \|\| harnessDay\(\), 'stage_fix', m\.stageKey\);/);
  assert.match(server, /notMe: !!v\.notMe/, 'a reload keeps the note');
  const adapter = read('nt8-tool-adapter.js');
  assert.match(adapter, /saveMoment: \(account, day, kind, value\) => call\('POST', '\/moment\?' \+ q\(\{ account, day, kind, value \}\)\),/);
  assert.match(adapter, /bridge\.saveMoment = async \(account, day, kind, value\) => \{ try \{ return \(await api\.saveMoment\(account, day, kind, value\)\)\.result \|\| 'failed'; \} catch \(_\) \{ return 'failed'; \} \};/);
});

test('wiring: the page draws Maru\'s own bubble with its mark and one tap; the AI assistant\'s messages are unchanged', () => {
  const ws = read(...KIT, 'live-ws.js');
  assert.match(ws, /case 'maru-line': if \(m\.id && m\.text\) call\(function \(u\) \{ if \(u\.say\) u\.say\(\{ id: m\.id, text: m\.text, type: 'maru', maru: \{ notMe: !!m\.notMe \} \}\); \}\); break;/);
  assert.match(ws, /maruNotMe: function \(id\) \{ return request\(\{ type: 'maru-not-me', id: id \}\); \},/);
  const chat = read(...KIT, 'v3-chat.jsx');
  assert.match(chat, /m\.type==='maru'\?<PPMaruMsg key=\{m\.id\|\|i\} m=\{m\}\/>:/);
  assert.match(chat, /function PPMaruMsg\(\{m\}\)/);
  assert.match(chat, />Not me<\/button>/);
  assert.match(chat, /Noted\. Maru will not say that again today\./);
  assert.match(chat, /window\.MaruMark&&<MaruMark size=\{14\}\/>/);
  assert.doesNotMatch(chat.slice(chat.indexOf('function PPMaruMsg'), chat.indexOf('function V3Chat')), /coach|signal/i);
});
