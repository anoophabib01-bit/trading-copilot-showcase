// function-register.test.js — no desk function disappears without a decision.
//
// WHY THIS FILE EXISTS. The engine behind the Trading desk is being changed while
// every function stays. Anoop: "I do not want to miss any function except the ones
// we plan to drop." scripts/function-register.js reads what the desk can do out of
// the source (message kinds both ways, web addresses, tabs and their cards, actions,
// chat chips, the page's scripts). test/fixtures/function-register.json is that list
// as it stood on desk-main 5cd9e50f, the version live on every desk on 2026-11-29.
//
// This test reads the source again and FAILS when a baseline entry is gone, unless
// test/fixtures/function-register-drops.json carries an approved entry for it.
// New entries never fail; they are printed so a reviewer sees them.
//
// It reads text only: it proves a function is still THERE, not that it still WORKS.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const reg = require('../scripts/function-register.js');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const baseline = readJson(reg.BASELINE);
const drops = readJson(reg.DROPS);
const current = reg.extract();
const diff = reg.compare(baseline, current.lists, drops);

const HOW_TO = [
  '',
  'What to do:',
  '  - If it went missing by accident: put it back.',
  '  - If it was renamed or changed on purpose and nothing was lost: save a new baseline. From the app folder run',
  '        node scripts/function-register.js --write',
  '    and commit test/fixtures/function-register.json and docs/DESK-FUNCTION-REGISTER.md with your change.',
  '  - If it is being REMOVED on purpose: that needs an approved entry in test/fixtures/function-register-drops.json:',
  '        { "list": "<list>", "name": "<name exactly as printed>", "reason": "<why>", "approved": true }',
  '    Only Anoop approves a drop. Do not use --write to make a removal pass.',
].join('\n');

test('no function in the register has disappeared (unless it is on the approved drop list)', () => {
  if (diff.dropped.length) {
    console.log('[function-register] gone, and on the approved drop list (' + diff.dropped.length + '):');
    for (const d of diff.dropped) console.log('    ' + d.list + ': ' + d.name);
  }
  if (diff.added.length) {
    console.log('[function-register] new since the baseline, not a failure (' + diff.added.length + '). Run "node scripts/function-register.js --write" to record them:');
    for (const a of diff.added) console.log('    ' + a.list + ': ' + a.name);
  }
  assert.ok(
    diff.missing.length === 0,
    diff.missing.length + ' desk function(s) in the register are no longer in the source:\n'
    + diff.missing.map((m) => '    ' + m.list + ': ' + m.name).join('\n')
    + '\n' + HOW_TO
  );
});

test('the register script could read everything it looks for', () => {
  assert.deepStrictEqual(
    current.warnings, [],
    'scripts/function-register.js met source it cannot read reliably. A list it cannot read is a list nobody is guarding; fix the script.'
  );
  for (const list of Object.keys(baseline)) {
    assert.ok(Array.isArray(current.lists[list]), 'the script no longer produces the list "' + list + '"');
  }
});

test('the drop list is well formed', () => {
  assert.ok(Array.isArray(drops), 'function-register-drops.json must be a list');
  for (const d of drops) {
    assert.ok(d && typeof d.list === 'string' && typeof d.name === 'string' && typeof d.reason === 'string' && d.reason.trim() && typeof d.approved === 'boolean',
      'each drop needs { list, name, reason, approved }: ' + JSON.stringify(d));
    assert.ok(Array.isArray(baseline[d.list]) && baseline[d.list].includes(d.name),
      'this drop names something that is not in the baseline (check the list and the exact name): ' + JSON.stringify(d));
  }
});

test('docs/DESK-FUNCTION-REGISTER.md is the page the script writes from the baseline', () => {
  const lf = (s) => s.replace(/\r\n/g, '\n');
  assert.ok(
    lf(fs.readFileSync(reg.DOC, 'utf8')) === lf(reg.markdown(baseline)),
    'docs/DESK-FUNCTION-REGISTER.md does not match test/fixtures/function-register.json. '
    + 'It is never edited by hand: from the app folder run "node scripts/function-register.js --markdown".'
  );
});
