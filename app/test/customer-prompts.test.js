// node --test test/customer-prompts.test.js
// Stage 1 (2026-11-29): a cloud desk's AI assistant gets customer instructions, not the owner's persona.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('../customer-prompts');
const mw = require('../market-wording');
const replyStyle = require('../reply-style');

const OWNER_OR_COACH = /Anoop|Habib|Livermore|Hubballi|Lucid|coach/i;
const PROMPTS = { CLOUD_PERSONA: cp.CLOUD_PERSONA, CLOUD_VOICE_PERSONA: cp.CLOUD_VOICE_PERSONA, cloudGuide: cp.cloudGuide() };

for (const [name, text] of Object.entries(PROMPTS)) {
  test(name + ': nothing of the owner and never the word coach', () => {
    assert.doesNotMatch(text, OWNER_OR_COACH);
    assert.doesNotMatch(text, /\bMNQ\b|\bMGC\b|\bIST\b|India/, 'no instrument, zone or country is assumed');
    assert.deepEqual(mw.ownerLeaks(text), []);
  });
  test(name + ': one name, the AI assistant, and the rules it must keep', () => {
    assert.match(text, /^You are Jessi, the trader's AI assistant/);
    assert.match(text, /Never tell the trader what to trade/);
    assert.match(text, /Never give a go or no-go/);
    assert.match(text, /Never predict/);
    assert.match(text, /Every figure you state must come from the data you were given/);
    assert.match(text, /cannot place, change, cancel or block an order/);
  });
  test(name + ': no "say yes when it is yes" line', () => {
    assert.doesNotMatch(text, /say yes/i);
    assert.doesNotMatch(text, /conditions match/i);
  });
  test(name + ': unchanged by the cloud rewrite, whatever the trader is called', () => {
    assert.equal(mw.freshPrompt(text, null), text);
    assert.equal(mw.freshPrompt(text, { configured: true, displayName: 'Priya', possessive: "Priya's" }), text);
  });
}

test('the cloud persona keeps the lean rules: live facts are never named, a broker mismatch is always said', () => {
  assert.match(cp.CLOUD_PERSONA, /never mention "the card"/);
  assert.match(cp.CLOUD_PERSONA, /app and the broker DISAGREE, say so in every reply/);
  assert.ok(cp.CLOUD_PERSONA.length < 4400, 'persona is ' + cp.CLOUD_PERSONA.length + ' chars');
});

test('the cloud system prompt is the persona then the reply contract, the same bytes every turn', () => {
  const s = cp.cloudStableSystem(replyStyle.OUTPUT_CONTRACT);
  assert.ok(s.startsWith(cp.CLOUD_PERSONA));
  assert.ok(s.endsWith(replyStyle.OUTPUT_CONTRACT));
  assert.equal(cp.cloudStableSystem(replyStyle.OUTPUT_CONTRACT), s);
  assert.equal(cp.cloudStableSystem(), cp.CLOUD_PERSONA);
});

test('voice keeps the spoken-length rule', () => {
  assert.ok(cp.CLOUD_VOICE_PERSONA.startsWith(cp.CLOUD_PERSONA));
  assert.match(cp.CLOUD_VOICE_PERSONA, /1-3 short spoken sentences/);
});

// Fix 4: the date line every cloud agent is given.
const AT = Date.UTC(2026, 10, 27, 14, 30, 5); // Fri 27 Nov 2026 20:00:05 IST, 09:30 New York
test('the cloud date line: IST for the app\'s data, and it never says where the trader is', () => {
  const a = cp.cloudDateAnchor(AT, null);
  assert.equal(a, 'Today is 2026-11-27 (Friday), 20:00:05 IST. All app data is kept in Indian Standard Time (UTC+5:30). '
    + 'Resolve "today"/"yesterday"/day-of-week strictly in IST from this line; never guess.'
    + " The trader's own time zone is not known: never assume where they are, and name the zone (IST) with every time you give.");
  assert.doesNotMatch(a, /is in India|Tradovate|US market/);
  assert.doesNotMatch(a, OWNER_OR_COACH);
});
test('the cloud date line with the trader\'s zone: their clock is named and times are to be given in it', () => {
  const a = cp.cloudDateAnchor(AT, 'America/New_York');
  assert.match(a, /^Today is 2026-11-27 \(Friday\), 20:00:05 IST\./);
  assert.match(a, /The trader's own clock is New York time, where it is now 09:30 on 2026-11-27\. When you tell the trader a time, give it in New York time and name the zone\.$/);
  assert.doesNotMatch(cp.cloudDateAnchor(AT, 'Asia/Kolkata'), /own clock|not known/);
});
test('server.js: the date line is the customer one on a cloud desk only', () => {
  assert.match(SERVER, /function istDateAnchor\(\) \{\r?\n  if \(CLOUD_DESK\) return customerPrompts\.cloudDateAnchor\(Date\.now\(\), deskTimeZone\(\)\);/);
});

// The wiring, read from the source (the server cannot be started inside a unit test).
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const slice = (from, len) => { const a = SERVER.indexOf(from); assert.ok(a >= 0, from + ' not found'); return SERVER.slice(a, a + len); };

test('server.js: a cloud desk\'s chat is given the customer persona, lean or full', () => {
  const fn = slice('async function handleJessiChat(', 9000);
  assert.match(fn, /CLOUD_DESK\s*\?\s*\(leanChat \? customerPrompts\.cloudStableSystem\(customerPrompts\.CLOUD_OUTPUT_CONTRACT\)/);
  assert.match(fn, /customerPrompts\.CLOUD_PERSONA \+ '\\n\\n' \+ buildJessiContext\(\) \+ customerPrompts\.CLOUD_OUTPUT_CONTRACT\)/);
});
test('server.js: a cloud desk\'s voice is given the customer persona', () => {
  assert.match(slice('async function handleJessiVoiceSend(', 9000), /\(CLOUD_DESK \? customerPrompts\.CLOUD_VOICE_PERSONA : JESSI_PERSONA_VOICE\)/);
  assert.match(slice('async function handleJessiVoiceSend(', 9000), /\(CLOUD_DESK \? customerPrompts\.CLOUD_OUTPUT_CONTRACT_SHORT : replyStyle\.OUTPUT_CONTRACT_SHORT\)/);
});
test('server.js: app_get_data "coaching" hands a cloud desk the customer guide, not the owner persona', () => {
  assert.match(SERVER, /coachingGuide: \(\) => \(CLOUD_DESK \? customerPrompts\.cloudGuide\(\) : JESSI_PERSONA\)/);
  assert.match(SERVER, /guideTitle: CLOUD_DESK \? customerPrompts\.GUIDE_TITLE : null/);
  assert.doesNotMatch(cp.GUIDE_TITLE, /coach/i);
});

test('jessi-app-data: the guide title is the owner\'s unless one is given', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'jessi-app-data.js'), 'utf8');
  assert.match(src, /\(deps\.guideTitle \|\| 'COACHING GUIDE \(full\)'\) \+ ':\\n' \+ deps\.coachingGuide\(\)/);
});

// Stage 1 (2026-11-29): the reply contract a customer's prompts are given. The owner's (reply-style.js) is unchanged.
for (const [name, text] of Object.entries({ CLOUD_OUTPUT_CONTRACT: cp.CLOUD_OUTPUT_CONTRACT, CLOUD_OUTPUT_CONTRACT_SHORT: cp.CLOUD_OUTPUT_CONTRACT_SHORT })) {
  test(name + ': no go/no-go, no "his" or "her", never coach, never a trade', () => {
    for (const bad of ['NO-GO', 'GO verdict', 'his ', 'her ', 'coach']) assert.ok(!text.toLowerCase().includes(bad.toLowerCase()), name + ' contains "' + bad + '"');
    assert.doesNotMatch(text, /\b(his|her|him|he|she)\b/i);
    assert.doesNotMatch(text, /recommendation|what to do/i);
    assert.match(text, /Never a trade/);
    assert.doesNotMatch(text, OWNER_OR_COACH);
    assert.deepEqual(mw.ownerLeaks(text), []);
  });
}
test('the owner keeps his own reply contract, word for word', () => {
  assert.match(replyStyle.OUTPUT_CONTRACT, /ONE recommendation, not three options/);
  assert.match(replyStyle.OUTPUT_CONTRACT, /\(5\) what to do/);
  assert.match(replyStyle.OUTPUT_CONTRACT, /that his day is NO-GO/);
  assert.notEqual(cp.CLOUD_OUTPUT_CONTRACT, replyStyle.OUTPUT_CONTRACT);
});
test('the cloud contract keeps the length budget, and its step is about the trader\'s own rules or record', () => {
  assert.match(cp.CLOUD_OUTPUT_CONTRACT, /5-6 SENTENCES MAXIMUM/);
  assert.match(cp.CLOUD_OUTPUT_CONTRACT, /one step about their own rules or record/);
  assert.match(cp.CLOUD_OUTPUT_CONTRACT, /NEVER A VERDICT/);
});

// ── Stage 1 (2026-11-29): the Loop, the day-close review, the day-close checks and Maru's re-wording ───────────────
const crypto = require('node:crypto');
const SRC = SERVER.replace(/\r\n/g, '\n');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const literal = (name) => { const a = SRC.indexOf('const ' + name + ' = `'); assert.ok(a >= 0, name); return SRC.slice(a, SRC.indexOf('`;\n', a)); };
const NEW_PROMPTS = {
  CLOUD_LOOP_PERSONA: cp.CLOUD_LOOP_PERSONA, CLOUD_POST_SESSION_PERSONA: cp.CLOUD_POST_SESSION_PERSONA, CLOUD_MARU_PERSONA: cp.CLOUD_MARU_PERSONA,
  ...Object.fromEntries(Object.entries(cp.CLOUD_WORKER_PERSONAS).map(([k, v]) => ['worker ' + k, v])),
};
for (const [name, text] of Object.entries(NEW_PROMPTS)) {
  test(name + ': nothing of the owner, never coach, no NO-GO, no "his "', () => {
    assert.doesNotMatch(text, OWNER_OR_COACH);
    assert.doesNotMatch(text, /\bMNQ\b|\bMGC\b|NO-GO/);
    assert.ok(!text.includes('his '), name + ' contains "his "');
    assert.doesNotMatch(text, /\b(his|him|he|her|she)\b/i);
    assert.deepEqual(mw.ownerLeaks(text), []);
    assert.equal(mw.freshPrompt(text, null), text, 'the cloud rewrite has nothing to change');
  });
  test(name + ': figures only from the data it was given', () => {
    assert.match(text, /Every figure you state must come from the (data|line) you were given/);
  });
}
for (const [name, text] of Object.entries({ CLOUD_LOOP_PERSONA: cp.CLOUD_LOOP_PERSONA, CLOUD_POST_SESSION_PERSONA: cp.CLOUD_POST_SESSION_PERSONA, CLOUD_MARU_PERSONA: cp.CLOUD_MARU_PERSONA })) {
  test(name + ': speaks as Jessi and never tells the trader what to trade', () => {
    assert.match(text, /^You are Jessi, the trader's AI assistant/);
    assert.match(text, /Never tell the trader what to trade/);
  });
}
test('the cloud Loop keeps its job: a repeat, today only, today\'s figures from their block, the day stop first, what was said before', () => {
  const t = cp.CLOUD_LOOP_PERSONA;
  assert.match(t, /You speak only about a repeat, only about today/);
  assert.match(t, /THE RECURRENCE RECORD/);
  assert.match(t, /Every figure you state about today must be copied from TODAY'S FIGURES exactly as written/);
  assert.match(t, /First read the day stop and the trade limit/);
  assert.match(t, /What was said before/);
  assert.match(t, /Never give a go or no-go/);
  assert.match(t, /never a trade/);
  assert.doesNotMatch(t, /Deva|structural fix|decision for right now/i);
});
test('the cloud Maru wording never names Maru', () => {
  assert.doesNotMatch(cp.CLOUD_MARU_PERSONA, /maru/i);
  assert.match(cp.CLOUD_MARU_PERSONA, /Never use any other name/);
});

// The Money tab card reads the stored review through day-close.js extractReview: "PLAN ADHERENCE ... PASS|FAIL" for
// the "PLAN PASS" chip and the first numbered item under "NEXT SESSION GUIDANCE" for "One fix for the next session".
test('the cloud day-close review keeps the seven sections the card reads, in order', () => {
  const t = cp.CLOUD_POST_SESSION_PERSONA;
  const heads = ['SESSION SUMMARY', 'PLAN ADHERENCE', 'RULE-BY-RULE COMPLIANCE', 'POSITIVES', 'NEGATIVES', 'PATTERN CHECK', 'NEXT SESSION GUIDANCE'];
  let at = t.indexOf('## OUTPUT FORMAT');
  heads.forEach((h, i) => { const j = t.indexOf((i + 1) + '. **' + h + '**', at); assert.ok(j > at, h + ' in order'); at = j; });
  assert.match(t, /End the section with the single word PASS or FAIL/);
  assert.match(t, /a numbered list \(1\., 2\., 3\.\)/);
  // A review written to that shape still fills the card.
  const sample = '1. **SESSION SUMMARY**: 3 trades.\n2. **PLAN ADHERENCE**: every rule kept. PASS\n7. **NEXT SESSION GUIDANCE**\n1. Write the size limit into your rules before the open.\n2. Take the break your rules set.';
  assert.deepEqual(require('../day-close').extractReview(sample), { plan: 'PASS', fix: 'Write the size limit into your rules before the open.' });
});

test('day-close checks: the customer wording replaces only the owner-worded topics, and the owner gets the same array', () => {
  const orch = require('../post-session-orchestrator');
  const all = orch.selectWorkers(['escalation', 'revenge', 'invertedRR', 'holdingLosers', 'giveback', 'fastEntries', 'biasAdherence', 'checklistSkip']);
  assert.equal(all.length, 8);
  assert.equal(cp.workersFor(all, false), all);
  const cloud = cp.workersFor(all, true);
  cloud.forEach((w, i) => {
    assert.equal(w.topic, all[i].topic); assert.equal(w.title, all[i].title);
    assert.equal(w.persona, cp.CLOUD_WORKER_PERSONAS[w.topic] || all[i].persona);
    assert.doesNotMatch(w.persona, OWNER_OR_COACH);
    assert.ok(!w.persona.includes('his '), w.topic);
  });
});

test('server.js: the Loop, the review, the checks and Maru take the customer text on a cloud desk only', () => {
  const loop = SRC.slice(SRC.indexOf('async function runLoopAgent('), SRC.indexOf('const LOOP_SEARCH_TERMS'));
  assert.match(loop, /\(CLOUD_DESK \? customerPrompts\.CLOUD_LOOP_PERSONA : LOOP_AGENT_PERSONA\) \+ '\\n\\n' \+ istDateAnchor\(\),/);
  assert.match(loop, /if \(!CLOUD_DESK\) parts\.push\('\\n## PROP-FIRM DOCTRINE/);
  assert.match(loop, /if \(!CLOUD_DESK\) parts\.push\(propFirmDoctrine\.LOOP_DOCTRINE\);/);
  const post = SRC.slice(SRC.indexOf('async function runPostSessionAnalysis('), SRC.indexOf('async function handlePostSessionReview('));
  assert.match(post, /\(CLOUD_DESK \? customerPrompts\.CLOUD_POST_SESSION_PERSONA : POST_SESSION_ANALYST_PERSONA\) \+ '\\n\\n' \+ istDateAnchor\(\),/);
  assert.match(SRC, /const workers = customerPrompts\.workersFor\(postSessionOrch\.selectWorkers\(flags\), CLOUD_DESK\);/);
  const wm = SRC.slice(SRC.indexOf('async function wordMoment('), SRC.indexOf('const momentType'));
  assert.match(wm, /kind === 'maru' \? \(CLOUD_DESK \? customerPrompts\.CLOUD_MARU_PERSONA : maru\.MARU_PERSONA\)/);
  assert.match(wm, /if \(CLOUD_DESK && \/\\bmaru\\b\/i\.test\(text\)\) return fixed;\n  return jessiMoments\.pickWording\(/);
  // The owner path: the same persona constant, nothing added after it.
  assert.equal((SRC.match(/LOOP_AGENT_PERSONA\) \+ '\\n\\n'/g) || []).length, 1);
  assert.equal((SRC.match(/POST_SESSION_ANALYST_PERSONA\) \+ '\\n\\n'/g) || []).length, 1);
});

test('the owner\'s prompts are byte-identical to before stage 1', () => {
  assert.equal(sha(literal('LOOP_AGENT_PERSONA')), '56e542daa688c0542d191baa8dbeee32483449fc537cc0da69f2deb00d9bc35d');
  assert.equal(sha(literal('POST_SESSION_ANALYST_PERSONA')), '51456bf0efee80d019b071e49d6b65fa347535a1fd86055bd3a609a8e7e28e0c');
  assert.equal(sha(require('../maru').MARU_PERSONA), '833ca5f2ed0148ec4adc4ae0691e24153a2d7ba5ace26f29535578cca9342b55');
  assert.equal(sha(fs.readFileSync(path.join(__dirname, '..', 'post-session-orchestrator.js'), 'utf8').replace(/\r\n/g, '\n')), '40771df14e6aff9024b959086df7e65ed6b62d9429a3d43a888175d9dff07ac0');
  // The owner Loop's context still carries the doctrine and the old empty-chat line.
  assert.ok(SRC.includes("(CLOUD_DESK ? 'Nothing on record: it is the first time the pattern has come up.' : 'Nothing on record — this is the first time you are raising this pattern with him.')"));
});

test('server.js: the old classic chat is answered as normal chat on a cloud desk; the owner keeps handleChat', () => {
  const at = SRC.indexOf("if (CLOUD_DESK && msg && msg.type === 'chat-send') msg.type = 'jessi-chat-send';");
  assert.ok(at > 0, 'chat-send is re-typed on a cloud desk');
  const sw = SRC.indexOf('    switch (msg.type) {', at);
  assert.ok(sw > at && sw - at < 800 && at > SRC.lastIndexOf('msg = JSON.parse(raw)', at), 'after the parse, before the dispatch switch');
  assert.match(SRC, /case 'chat-send':        handleChat\(ws, msg\);        break;/);
});
