'use strict';
// ── trader-profile.test.js (2026-09-29) ────────────────────────────────────
// Item 5. A customer whose coach says another man's name in their first
// session is gone, and nothing else on the roadmap destroys trust that fast.
//
// The guard at the bottom is the point of the file: it renders the REAL
// persona and asserts it is clean. A test over the source text would pass
// while the assembled prompt still leaked.

const { test } = require('node:test');
const assert = require('node:assert');

const tp = require('../trader-profile.js');
const claudeAgent = require('../claude-agent.js');

const buildSystemPrompt = (claudeAgent._debug || claudeAgent).buildSystemPrompt;

// ── resolve ────────────────────────────────────────────────────────────────

test('an unconfigured install addresses "the trader", not a stranger by name', () => {
  const p = tp.resolve({});
  assert.strictEqual(p.configured, false);
  assert.strictEqual(p.displayName, 'the trader');
  assert.strictEqual(p.possessive, "the trader's");
  assert.strictEqual(p.name, null);
});

test('a configured name is used verbatim, including its possessive', () => {
  const p = tp.resolve({ traderName: 'Priya R', traderLocation: 'Singapore' });
  assert.strictEqual(p.configured, true);
  assert.strictEqual(p.displayName, 'Priya R');
  assert.strictEqual(p.possessive, "Priya R's");
  assert.strictEqual(p.location, 'Singapore');
});

test('whitespace is not a name', () => {
  assert.strictEqual(tp.resolve({ traderName: '   ' }).configured, false);
  assert.strictEqual(tp.resolve({ traderName: null }).configured, false);
  assert.strictEqual(tp.resolve(null).configured, false);
});

// ── applyProfile ───────────────────────────────────────────────────────────

test('ONE pass: the longest literal wins and cannot cascade', () => {
  // The first draft looped literal-by-literal and turned "Anoop Habib's" into
  // "Anoop Habib Habib's", because the second literal matched inside the first
  // one's output. A single alternation consumes each match exactly once.
  const out = tp.applyProfile("Anoop Habib's co-pilot", tp.resolve({ traderName: 'Anoop Habib' }));
  assert.strictEqual(out, "Anoop Habib's co-pilot");
  assert.strictEqual(out.split('Habib').length - 1, 1, 'the surname was duplicated');
});

test('the personal name is replaced for a different trader', () => {
  const out = tp.applyProfile("Anoop Habib's co-pilot. Anoop trades MNQ.", tp.resolve({ traderName: 'Priya R' }));
  assert.match(out, /Priya R's co-pilot/);
  assert.match(out, /Priya R trades MNQ/);
  assert.doesNotMatch(out, /Anoop/);
});

test('the personal name is replaced with a neutral form when nobody is configured', () => {
  const out = tp.applyProfile("Anoop Habib's co-pilot. Anoop trades MNQ.", tp.resolve({}));
  assert.match(out, /the trader's co-pilot/);
  assert.match(out, /the trader trades MNQ/);
  assert.doesNotMatch(out, /Anoop/);
});

test('an unset location is stated as unset, never invented', () => {
  const out = tp.applyProfile('Based in Hubballi, Karnataka, India (IST)', tp.resolve({}));
  assert.doesNotMatch(out, /Hubballi/);
  assert.match(out, /location not set/);
});

test('a configured location replaces the original one', () => {
  const out = tp.applyProfile('Based in Hubballi, Karnataka, India (IST)',
    tp.resolve({ traderName: 'Priya R', traderLocation: 'Singapore' }));
  assert.match(out, /Based in Singapore/);
});

test('PRONOUNS: nobody is assigned a gender, including a named trader', () => {
  // A name is not evidence of pronouns. The first draft only neutralised these
  // for the unconfigured case, so a configured trader who is not the original
  // author got "Priya R's co-pilot ... his TradingView chart".
  const named = tp.applyProfile("Anoop's co-pilot reads his TradingView chart and his account",
    tp.resolve({ traderName: 'Priya R' }));
  assert.match(named, /their TradingView/);
  assert.match(named, /their account/);
  assert.doesNotMatch(named, /\bhis\b/);

  const neutral = tp.applyProfile('reads his TradingView chart', tp.resolve({}));
  assert.match(neutral, /their TradingView/);
});

test('text with nothing personal in it is returned untouched', () => {
  const s = 'Size cap is 4 contracts and the daily loss tier is -$250.';
  assert.strictEqual(tp.applyProfile(s, tp.resolve({})), s);
  assert.strictEqual(tp.applyProfile('', tp.resolve({})), '');
  assert.strictEqual(tp.applyProfile(null, tp.resolve({})), null);
});

// ── leaks ──────────────────────────────────────────────────────────────────

test('leaks() does not flag a profile for saying its OWN name', () => {
  // The check would otherwise fail loudest on the one install where nothing is
  // wrong: the allowed name "Anoop Habib" contains the forbidden "Anoop".
  const p = tp.resolve({ traderName: 'Anoop Habib', traderLocation: 'Hubballi, Karnataka, India' });
  assert.deepStrictEqual(tp.leaks("Anoop Habib's chart, Hubballi, Karnataka, India", p), []);
});

test('leaks() catches a personal detail the profile did not authorise', () => {
  assert.deepStrictEqual(tp.leaks("Anoop's chart", tp.resolve({ traderName: 'Priya R' })), ["Anoop's", 'Anoop']);
  assert.ok(tp.leaks('Hubballi, Karnataka, India', tp.resolve({})).length > 0);
});

// ── THE GUARD: the persona the model actually receives ─────────────────────

test('GUARD: the rendered persona leaks nothing on an unconfigured install', () => {
  for (const mode of ['eval', 'funded']) {
    const prompt = buildSystemPrompt(mode, {});
    const found = tp.leaks(prompt, tp.resolve({}));
    assert.deepStrictEqual(found, [], mode + ' persona leaks: ' + found.join(', '));
    assert.match(prompt, /the trader/, mode + ' persona should address the trader neutrally');
  }
});

test('GUARD: the rendered persona leaks nothing for a DIFFERENT named trader', () => {
  const cfg = { traderName: 'Priya R', traderLocation: 'Singapore' };
  for (const mode of ['eval', 'funded']) {
    const prompt = buildSystemPrompt(mode, cfg);
    const found = tp.leaks(prompt, tp.resolve(cfg));
    assert.deepStrictEqual(found, [], mode + ' persona leaks: ' + found.join(', '));
    assert.match(prompt, /Priya R/, mode + ' persona should use the configured name');
  }
});

test('the original trader still gets the persona exactly as written', () => {
  const cfg = { traderName: 'Anoop Habib', traderLocation: 'Hubballi, Karnataka, India' };
  const prompt = buildSystemPrompt('eval', cfg);
  assert.match(prompt, /Anoop Habib's real-time trading partner in PayoutPartner/);
  assert.deepStrictEqual(tp.leaks(prompt, tp.resolve(cfg)), []);
});

test('buildSystemPrompt never throws on a missing or broken config', () => {
  assert.doesNotThrow(() => buildSystemPrompt('eval'));
  assert.doesNotThrow(() => buildSystemPrompt('eval', null));
  assert.doesNotThrow(() => buildSystemPrompt('funded', {}));
});
