// 2026-11-25 Anoop's screenshot (02:04 IST): the tab bar started at the far left while the chat cards sat in a centred
// column with empty bands on both sides. "That whole gap needs to be covered, and all the tabs ... need to always be
// above the chat." And: "you can already see so many outputs before the day starts" -> a fresh start each session.
// Pins: (1) the session-fold rule, DST-safe; (2) the one-column markup (bar and cards share edges, bar sticky).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const UI = path.join(__dirname, '../renderer/design/ui_kits/payoutpartner');
const read = (f) => fs.readFileSync(path.join(UI, f), 'utf8');
const SF = require(path.join(UI, 'session-fold.js'));
const at = (iso) => Date.parse(iso);
const hl = (id, iso) => ({ type: 'thread', id: 'hl-' + id, title: id, at: at(iso) });

test('sessions are the harness’s: Asia 18:00-03:00, London 03:00-08:00, New York 08:00-18:00, New York time', () => {
  assert.deepStrictEqual(SF.marketSession(at('2026-11-24T20:41:00Z')), { name: 'New York', key: '2026-11-24 New York' }); // 15:41 EST
  assert.deepStrictEqual(SF.marketSession(at('2026-11-24T23:30:00Z')), { name: 'Asia', key: '2026-11-25 Asia' }); // 18:30 EST: the next day's Asia
  assert.deepStrictEqual(SF.marketSession(at('2026-11-25T07:59:00Z')), { name: 'Asia', key: '2026-11-25 Asia' }); // 02:59 EST
  assert.deepStrictEqual(SF.marketSession(at('2026-11-25T08:00:00Z')), { name: 'London', key: '2026-11-25 London' }); // 03:00 EST
  assert.deepStrictEqual(SF.marketSession(at('2026-11-25T13:00:00Z')), { name: 'New York', key: '2026-11-25 New York' }); // 08:00 EST
  assert.deepStrictEqual(SF.marketSession('2026-11-25T13:00:00Z'), SF.marketSession(at('2026-11-25T13:00:00Z')), 'ISO or ms');
  assert.strictEqual(SF.marketSession('not a time'), null);
});

test('DST: the same UTC hour is a different session in summer and winter, and the switch nights are right', () => {
  assert.strictEqual(SF.marketSession(at('2026-07-15T22:30:00Z')).name, 'Asia'); // 18:30 EDT
  assert.strictEqual(SF.marketSession(at('2026-01-15T22:30:00Z')).name, 'New York'); // 17:30 EST
  // Spring forward, 8 Mar 2026: 07:30Z is 03:30 EDT (London), a fixed -5 offset would say 02:30 (Asia).
  assert.strictEqual(SF.marketSession(at('2026-03-08T06:30:00Z')).name, 'Asia');
  assert.strictEqual(SF.marketSession(at('2026-03-08T07:30:00Z')).name, 'London');
  // Fall back, 1 Nov 2026: 07:30Z is 02:30 EST (Asia), a fixed -4 offset would say 03:30 (London).
  assert.strictEqual(SF.marketSession(at('2026-11-01T07:30:00Z')).name, 'Asia');
  assert.strictEqual(SF.marketSession(at('2026-11-01T08:30:00Z')).name, 'London');
});

test('harness lines from earlier sessions of today fold; the current session’s lines show', () => {
  const now = at('2026-11-24T20:41:00Z'); // New York session
  const msgs = [
    { type: 'coach', text: 'Live data loaded' },
    hl('asia', '2026-11-24T06:41:00Z'), // 01:41 EST, Asia
    hl('london', '2026-11-24T11:41:00Z'), // 06:41 EST, London
    { role: 'user', text: 'hi' },
    { type: 'thread', id: 'cel-1', title: 'not a harness line', at: at('2026-11-24T06:00:00Z') },
    hl('ny', '2026-11-24T20:21:00Z'), // 15:21 EST, New York
  ];
  const s = SF.split(msgs, now);
  assert.deepStrictEqual(s.earlier, [1, 2], 'Asia and London lines fold');
  assert.strictEqual(s.firstAt, 1, 'the one row goes where the first folded line was');
  assert.strictEqual(s.session, 'New York');
  assert.strictEqual(SF.folds(msgs[5], now), false, 'the current session shows');
  assert.strictEqual(SF.folds(msgs[4], now), false, 'only harness lines fold');
  assert.strictEqual(SF.folds({ type: 'thread', id: 'hl-x', at: NaN }, now), false, 'an unreadable time stays shown');
  assert.strictEqual(SF.rowText(1), 'Earlier today: 1 line');
  assert.strictEqual(SF.rowText(4), 'Earlier today: 4 lines');
});

test('a new session starts clean: at 18:00 New York the day’s New York lines fold too (DST-safe)', () => {
  const lines = [hl('ny', '2026-07-15T21:00:00Z')]; // 17:00 EDT, New York
  assert.deepStrictEqual(SF.split(lines, at('2026-07-15T21:59:00Z')).earlier, [], '17:59 EDT: still New York');
  assert.deepStrictEqual(SF.split(lines, at('2026-07-15T22:01:00Z')).earlier, [0], '18:01 EDT: Asia, folded');
  assert.deepStrictEqual(SF.split([], at('2026-07-15T22:01:00Z')), { earlier: [], firstAt: -1, session: 'Asia' });
});

test('the fold is display only, in the chat; the today-only replay is unchanged', () => {
  const chat = read('v3-chat.jsx');
  assert.match(chat, /const fold=window\.PPSessionFold\?window\.PPSessionFold\.split\(msgs,Date\.now\(\)\):\{earlier:\[\],firstAt:-1\};/);
  assert.match(chat, /msgs\.map\(\(m,i\)=>i===fold\.firstAt\?\[foldRow,!folded\.has\(i\)&&one\(m,i\)\]:folded\.has\(i\)\?null:one\(m,i\)\)/);
  assert.match(chat, /data-fold="earlier"[^\n]*rowText\(fold\.earlier\.length\)[^\n]*\{showEarlier\?'hide':'show'\}/);
  assert.doesNotMatch(chat, /setMsgs\([^)]*PPSessionFold/, 'nothing is removed from the messages');
  const html = read('Workspace live.html');
  assert.ok(html.indexOf('src="session-fold.js"') > 0 && html.indexOf('src="session-fold.js"') < html.indexOf('v3-chat.jsx'), 'loaded before the chat');
  assert.match(fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8'), /require\('\.\/harness-lines'\)\.forDay\(harnessSeen\.recent,/);
});

test('one column: the tab bar is the sticky first row inside the chat scroller, so its edges are the cards’ edges', () => {
  const chat = read('v3-chat.jsx'), shell = read('v2-shell.jsx');
  assert.doesNotMatch(chat, /maxWidth:W\b|const W=1200/, 'no centred max width on the chat column');
  assert.doesNotMatch(chat, /alignItems:'center',background:'var\(--bg\)'/, 'the column is not centred');
  assert.match(chat, /<div ref=\{ref\} data-chat-column="1" style=\{\{flex:1,overflow:'auto',padding:\(bar\?'0':'8px'\)\+' 20px 4px'[^\n]*\r?\n\s*\{bar&&bar\(<><PPCoachMeter\/>\{modeCtl\}<\/>\)\}\r?\n\s*\{msgs\.map/);
  assert.match(chat, /const TEXT_MAX='90ch';/, 'only the text line inside a reply is limited');
  assert.match(chat, /fontSize:13\.5,lineHeight:1\.55,maxWidth:TEXT_MAX,/);
  const tb = shell.slice(shell.indexOf('function PPTabBar('), shell.indexOf('function V2Alarms('));
  assert.match(tb, /style=\{\{position:'sticky',top:0,zIndex:5,[^}]*padding:0,[^}]*background:'var\(--bg\)'/, 'sticky, no side padding, opaque');
  assert.match(tb, /\{right&&<div style=\{\{marginLeft:'auto'/, 'the right-end controls stay inside the bar');
});

test('a tab fills the same column: bar sticky inside its scroller, no 1360 px centred panel, read-only keeps the bar usable', () => {
  const html = read('Workspace live.html');
  const panel = html.slice(html.indexOf('if(tab!==\'chat\'){'), html.indexOf('return <div style={{height:\'100%\''));
  assert.doesNotMatch(html, /panelMax/);
  assert.match(panel, /<div key=\{tab\} data-tab-column="1" style=\{\{flex:1,overflow:'auto',padding:'0 20px'\}\}>\s*\{tabBar\(/);
  assert.match(panel, /<div style=\{\{padding:'4px 0 40px',pointerEvents:readOnly\?'none':'auto'\}\}>/, 'a breached account blocks the content, never the tabs');
  for (const s of ['{LIVE&&<PPDayStopOverlay/>}', '<V2Toasts items={toasts}', '<V2Alarms ctx={alertCtx}', '{!full&&<V2Left ']) assert.ok(html.includes(s), s + ' unchanged');
});
