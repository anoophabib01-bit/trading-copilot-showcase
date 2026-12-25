'use strict';
// One brain, Phase G (2026-11-26): the AI assistant's three moments (master plan OC1-OC3) in fixed words. On Standard
// these lines are what the trader reads; on Pro and Elite the AI may re-word them from the SAME facts, and a re-wording
// that adds a figure is thrown away for these lines (server.js speakMoment). Facts only; never what to trade.
const { test } = require('node:test');
const assert = require('node:assert');
const M = require('../jessi-moments');

test('before (OC1): the account, today\'s limits, one thing carried over', () => {
  assert.equal(M.morning({ account: 'Lucid 25K', limits: '2 a day; day stop $500; per-trade stop $50', carried: 'Last session: held 1, slipped 3. Trades outside your rules: -$611. Trades inside your rules: +$291.' }),
    'Desk open on Lucid 25K.\nToday\'s limits: 2 a day; day stop $500; per-trade stop $50.\nLast session: held 1, slipped 3. Trades outside your rules: -$611. Trades inside your rules: +$291.');
  assert.equal(M.morning({ account: 'Lucid 25K', limits: '', carried: null }), 'Desk open on Lucid 25K.\nNo rules are set for this account yet, so nothing is judged until you set them in Rules.');
});

test('during (OC3): a repeat, with what the last one closed at; nothing when the last one is not known', () => {
  const line = { account: 'Sim101', day: '2026-11-25', code: 'size_cap', level: 'hit', text: 'Size 78 on MNQ 12-26. Your max size is 2. That is 6 in the last 7 days.', at: '2026-11-25T13:13:24Z' };
  assert.equal(M.repeat({ line, previous: { at: '2026-11-25T12:48:49Z', pnl: 920 } }), 'Repeat: size over your max. The last one, earlier today, closed +$920.');
  assert.equal(M.repeat({ line, previous: { at: '2026-11-24T12:24:56Z', pnl: -63 } }), 'Repeat: size over your max. The last one, on a past day, closed -$63.');
  assert.equal(M.repeat({ line: { ...line, account: '1@X' }, previous: { at: '2026-11-25T12:00:00Z', pnl: -12.5 }, forex: true }), 'Repeat: size over your max. The last one, earlier today, closed -$12.50.');
  assert.equal(M.repeat({ line, previous: null }), null, 'silent when unsure');
});

test('after (OC2): three lines: the day, what cost most (or every trade inside the rules), then the payout pace or tomorrow\'s limits', () => {
  const day = { closes: [{}, {}, {}], pnl: 728, unknown: 0, lines: [{ level: 'hit' }], dayLine: 'Today: held 3, slipped 6. Trades outside your rules: +$981. Trades inside your rules: +$15.', payoutLine: null };
  assert.equal(M.closingBell({ day, costliest: { label: 'going past your per-trade stop', pnl: -192, trades: 2 }, limits: 'day stop $500' }),
    'Today: 3 closed trades, +$728. Held 3, slipped 6. Trades outside your rules: +$981. Trades inside your rules: +$15.\nWhat cost most: going past your per-trade stop, -$192 over 2 trades.\nTomorrow: the same limits, day stop $500.');
  assert.equal(M.closingBell({ day: { ...day, lines: [], dayLine: null, payoutLine: 'Target: $1,200 to go. At your inside-the-rules pace that is about 6 trading days.' }, costliest: null, limits: 'day stop $500' }),
    'Today: 3 closed trades, +$728.\nEvery closed trade stayed inside your rules.\nTarget: $1,200 to go. At your inside-the-rules pace that is about 6 trading days.');
  assert.equal(M.closingBell({ day, costliest: null, limits: '' }).split('\n')[1], 'The trades with a rule broken did not lose money today.');
  assert.equal(M.closingBell({ day, costliest: null, limits: '' }).split('\n')[2], 'Tomorrow: set your rules before the first trade.');
  assert.equal(M.closingBell({ day: { ...day, closes: [] }, costliest: null, limits: '' }), null, 'no closed trade today: no closing bell');
});

// Found in the rehearsal on habib22's futures desk (26 Nov): an account with no rules saved gets the harness's other day
// line ("Today: 7 trades, +$248. No rules saved, so nothing was judged."). The bell said the totals twice and then that
// every trade stayed inside the rules, which is not true when there are none.
test('after (OC2), no rules saved: the harness\'s day line as it is, no "inside your rules" line, then set your rules', () => {
  const day = { closes: [{}, {}, {}, {}, {}, {}, {}], pnl: 248, unknown: 0, lines: [], dayLine: 'Today: 7 trades, +$248. No rules saved, so nothing was judged.', payoutLine: null };
  assert.equal(M.closingBell({ day, costliest: null, limits: '' }),
    'Today: 7 trades, +$248. No rules saved, so nothing was judged.\nTomorrow: set your rules before the first trade.');
  assert.doesNotMatch(M.closingBell({ day, costliest: null, limits: '' }), /inside your rules/);
});

test('the AI may re-word a moment, from the same facts only: the instruction says so, and gives the facts and the fixed words', () => {
  const p = M.rewordPrompt('morning', 'Desk open on Lucid 25K.\nToday\'s limits: day stop $500.');
  assert.match(M.MOMENT_PERSONA, /Use only the facts given/);
  assert.match(M.MOMENT_PERSONA, /never tell the trader what or when to trade/i);
  assert.match(M.MOMENT_PERSONA, /never guess how they feel/i);
  assert.match(M.MOMENT_PERSONA, /the AI assistant/);
  assert.doesNotMatch(M.MOMENT_PERSONA, /coach/i);
  assert.doesNotMatch(M.MOMENT_PERSONA, /signal/i);
  assert.doesNotMatch(M.MOMENT_PERSONA, /\$\d|\d+ (min|trades?|lots?)/, 'no rule number in the instruction itself');
  assert.match(p, /Moment: the trader just opened the desk/);
  assert.match(p, /at most 3 short lines/);
  assert.match(p, /Desk open on Lucid 25K\.\nToday's limits: day stop \$500\./);
  assert.equal(M.MAX_LINES.repeat, 1);
});

test('pickWording: the AI\'s words only when they add nothing: no new number, no new money, within the line limit', () => {
  const G = require('../verdict-grounding');
  const ok = (t, f) => G.checkGrounding(t, f, {}).ok;
  const fixed = 'Desk open on Lucid 25K.\nToday\'s limits: 2 a day; day stop $500.\nLast session: held 1, slipped 3. Trades outside your rules: -$611.';
  const good = 'Morning. You are on Lucid 25K: 2 trades a day and a $500 day stop.\nLast session you held 1 and slipped 3; the slips cost -$611.';
  assert.equal(M.pickWording('morning', fixed, good, ok), good);
  assert.equal(M.pickWording('morning', fixed, 'You are on Lucid 25K. Keep it to 2 trades and stop at $450.', ok), fixed, 'a new money figure');
  assert.equal(M.pickWording('morning', fixed, 'You are on Lucid 25K. That is about 6 days to the payout.', ok), fixed, 'a new number of any kind');
  assert.equal(M.pickWording('morning', fixed, 'a\nb\nc\nd', ok), fixed, 'past the line limit');
  assert.equal(M.pickWording('morning', fixed, '   ', ok), fixed, 'empty');
  assert.equal(M.pickWording('repeat', 'Repeat: size over your max. The last one, earlier today, closed +$920.', 'Same size slip as earlier.\nThat one closed +$920.', ok), 'Repeat: size over your max. The last one, earlier today, closed +$920.', 'repeat is one line');
  assert.equal(M.pickWording('morning', 'Desk open on X. Today\'s limits: day stop $1,500.', 'On X today; your day stop is $1,500.', ok), 'On X today; your day stop is $1,500.', 'thousands separators match');
  assert.equal(M.pickWording('morning', fixed, good, () => { throw new Error('x'); }), fixed, 'a failing check keeps the fixed words');
  // Found in the rehearsal (26 Nov): the AI dropped the carried-over line, the one fact the morning exists to say.
  assert.equal(M.pickWording('morning', fixed, 'You are on Lucid 25K: 2 trades a day and a $500 day stop.', ok), fixed, 'a dropped fact (its numbers missing) keeps the fixed words');
});

test('pickWording compares numbers, not their formatting; a sign or a % must match', () => {
  const ok = () => true;
  const f = 'Target: $1,234 to go. Today: 7 trades, +$248. Gave back 40%. MNQ 12-26.';
  assert.equal(M.pickWording('closing', f, 'Still $1234.00 to the target.\nToday 7 trades, +$248, gave back 40% on MNQ 12-26.', ok), 'Still $1234.00 to the target.\nToday 7 trades, +$248, gave back 40% on MNQ 12-26.', '$1,234 = 1234.00; 12-26 is a contract');
  assert.equal(M.pickWording('closing', f, 'Still $1,234 to go. Today 7 trades, $248. Gave back 40%. MNQ 12-26.', ok), f, '"+$248" is not "$248"');
  assert.equal(M.pickWording('closing', f, 'Still $1,234 to go. Today 7 trades, +$248. Gave back 40. MNQ 12-26.', ok), f, '"40%" is not "40"');
  assert.equal(M.pickWording('closing', 'Closed −$12.50 today.', 'Today closed -$12.5.', ok), 'Today closed -$12.5.', 'a typographic minus and trailing zeros are the same number');
  assert.equal(M.pickWording('morning', 'Desk open on Lucid 25K (LFE02565903500001).', 'You are on Lucid 25K today.', ok), 'You are on Lucid 25K today.', 'an account id is a word, not a figure');
});

test('wiring: her brief every turn, read_harness on a cloud desk, the three moments, one voice on a customer desk', () => {
  const read = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
  const server = read('server.js');
  assert.match(server, /leanBrain\.withLiveBlock\(messages, situationCardNow\(\) \+ \(CLOUD_DESK \? '\\n\\n' \+ cloudChartContext\(\) \+ '\\n\\n' \+ await harnessBriefNow\(\) : ''\)\)/, 'the HARNESS RECORD in the live block of every chat turn');
  assert.match(server, /const JESSI_CLOUD_TOOLS = \[\.\.\.JESSI_APP_TOOLS, READ_HARNESS_TOOL\];/);
  assert.match(server, /name: 'read_harness',/);
  assert.match(server, /if \(name === 'read_harness'\) return readHarnessTool\(args\);/);
  assert.match(server, /return jessiMoments\.pickWording\(kind, fixed, text, \(t, f\) => verdictGrounding\.checkGrounding\(t, f, getActiveRules\(\)\)\.ok\);/);
  assert.match(server, /async function wordMoment\(kind, fixed\) \{\n  if \(kind === 'maru-spiral' \|\| !aiAvailable\(\)\) return fixed;/, 'Standard (no AI): the fixed words (and Maru in a spiral, Phase H)');
  assert.match(server, /st\.said\[id\] = \{ text: fixed, kind, day: harnessDay\(\), at: Date\.now\(\), pending: true, \.\.\.x \}; \/\/ claimed first/, 'a second trigger never doubles a moment');
  assert.match(server, /for \(const m of momentsToday\(\)\) send\(ws, \{ type: momentType\(m\.kind\), \.\.\.m, replay: true \}\);\n    setTimeout\(function \(\) \{ maybeMorning\(\)/, 'OC1 on desk open, after today\'s replay');
  assert.match(server, /if \(card\.level === 'hit' && card\.account === deskAccount\(\) && \(harnessBrief\.repeatCount\(card\.title\) \|\| 0\) >= 2\) maybeRepeat\(card\)/, 'OC3 on a repeat line of the open account');
  assert.match(server, /setInterval\(function \(\) \{ maybeClosingBell\(\)\.catch/, 'OC2 checked every minute');
  assert.match(server, /if \(!CLOUD_DESK \|\| !acct \|\| !harnessTradesOn\) return;/, 'no bell without the closed-trades feed');
  assert.match(server, /if \(open\.length\) return;/, 'never while a position is open');
  assert.doesNotMatch(server.slice(server.indexOf('async function speakMoment'), server.indexOf('function momentsToday')), /email|mailer|sendMail/i, 'desk only, no email');
  const ws = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'live-ws.js');
  assert.match(ws, /case 'jessi-moment': if \(m\.id && m\.text\) call\(function \(u\) \{ if \(u\.say\) u\.say\(\{ id: m\.id, text: m\.text \}\);/);
  assert.match(ws, /\(window\.PP_CLOUD \? ' Jessi · ' : ' THE LOOP — '\)/, 'OC3: the Loop loses its own name on a customer desk (stage 1, 2026-11-29: the one name is Jessi)');
  const page = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'Workspace live.html');
  assert.match(page, /say:msg=>setMsgs\(m=>\{[^}]*const row=\{type:msg\.type\|\|'coach',text:msg\.text,id:msg\.id,maru:msg\.maru\|\|null,local:true\};/, 'her own message (or Maru\'s, Phase H), same id replaces, no tab switch');
  const morning = read('renderer', 'design', 'ui_kits', 'payoutpartner', 'v3-morning.jsx');
  assert.match(morning, /if\(start&&r\.cloud&&r\.carried&&window\.PPThread\)window\.PPThread\(\{id:'morning-'\+r\.today,title:r\.carried,tone:'info'\}\);/, 'decision A: Start my day pins the harness\'s carried-over fact');
  assert.match(morning, /\{!r\.cloud&&<div style=\{\{marginTop:12,padding:'8px 12px',borderLeft:'3px solid var\(--amber\)'/, 'decision A: no desk-own "one fix" on a cloud desk');
  assert.match(server, /recap\.cloud = true; recap\.carried = harnessBrief\.carriedOver\(/);
});
