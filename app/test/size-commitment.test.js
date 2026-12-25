'use strict';
// ── Tests for size-commitment.js ──────────────────────────────────────────────
// Pure module — no I/O. State is passed in and returned.

const assert = require('node:assert');
const sc = require('../size-commitment');

function fresh() { return sc.defaultCommitment(); }
function commit(size, account) { return sc.commit({ size, account: account || 'a' }); }
function unlockC(c, reason) { return sc.unlock(c, reason); }

// ── commit ───────────────────────────────────────────────────────────────────

{
  const r = sc.commit({ size: 1 });
  assert.strictEqual(r.error, 'size must be between 2 and 6');
  console.log('PASS: rejects size < 2');
}
{
  const r = sc.commit({ size: 7 });
  assert.strictEqual(r.error, 'size must be between 2 and 6');
  console.log('PASS: rejects size > 6');
}
{
  const r = sc.commit({ size: 'abc' });
  assert.strictEqual(r.error, 'size must be between 2 and 6');
  console.log('PASS: rejects non-number');
}

{
  const r = commit(2, 'test-account');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.commitment.size, 2);
  assert.strictEqual(r.commitment.account, 'test-account');
  assert.strictEqual(r.commitment.unlocked, false);
  console.log('PASS: valid commitment accepted');
}

{
  const r = commit(2.7);
  assert.strictEqual(r.commitment.size, 3);
  console.log('PASS: rounds size to integer');
}

// ── isLocked ──────────────────────────────────────────────────────────────────

{
  assert.strictEqual(sc.isLocked(fresh()), false);
  console.log('PASS: not locked before commit');
}
{
  const c = commit(3).commitment;
  assert.strictEqual(sc.isLocked(c), true);
  console.log('PASS: locked after commit');
}
{
  const c = commit(3).commitment;
  const u = unlockC(c, 'I need more size').commitment;
  assert.strictEqual(sc.isLocked(u), false);
  console.log('PASS: unlocked after unlock');
}

// ── isWithinCommitment ────────────────────────────────────────────────────────

{
  const c = commit(3).commitment;
  assert.strictEqual(sc.isWithinCommitment(c, 3), true, 'exact cap is within');
  assert.strictEqual(sc.isWithinCommitment(c, 2), true, 'under cap is within');
  assert.strictEqual(sc.isWithinCommitment(c, 4), false, 'over cap is outside');
  console.log('PASS: isWithinCommitment checks');
}

{
  assert.strictEqual(sc.isWithinCommitment(fresh(), 99), true);
  console.log('PASS: no commitment allows any size');
}

// ── unlock ───────────────────────────────────────────────────────────────────

{
  const c = commit(3).commitment;
  const r = unlockC(c, 'no');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'reason must be at least 10 characters');
  console.log('PASS: short reason rejected');
}

{
  const c = commit(3).commitment;
  const r = unlockC(c, 'Market is moving fast, need 4 lots');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.commitment.unlocked, true);
  assert.strictEqual(r.commitment.unlockReason, 'Market is moving fast, need 4 lots');
  console.log('PASS: valid reason accepted');
}

{
  const c = commit(3).commitment;
  const u1 = unlockC(c, 'I need more size').commitment;
  const u2 = unlockC(u1, 'another reason');
  assert.strictEqual(u2.ok, false);
  assert.strictEqual(u2.reason, 'already unlocked today');
  console.log('PASS: double unlock rejected');
}

// Cannot unlock without commitment
{
  const r = unlockC(fresh(), 'some reason');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'no size committed yet');
  console.log('PASS: unlock requires prior commitment');
}

// ── setSize ───────────────────────────────────────────────────────────────────

{
  const r = sc.setSize(fresh(), 4);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'no prior commitment — use commit() first');
  console.log('PASS: setSize requires prior commit');
}

{
  const c = commit(3).commitment;
  const r = sc.setSize(c, 4);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'must unlock before changing size');
  console.log('PASS: setSize requires unlock');
}

{
  const c = commit(3).commitment;
  const u = unlockC(c, 'Setup is high conviction, 4 lots warranted').commitment;
  const s = sc.setSize(u, 4);
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.commitment.size, 4);
  assert.strictEqual(s.commitment.unlocked, false, 're-locks after set');
  console.log('PASS: unlock then setSize works');
}

{
  const c = commit(3).commitment;
  const u = unlockC(c, 'Need more size').commitment;
  const r = sc.setSize(u, 8);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'size must be between 2 and 6');
  console.log('PASS: setSize clamps to 2-6');
}

// ── grade ─────────────────────────────────────────────────────────────────────

{
  const c = commit(2).commitment;
  const g = sc.grade(c, [2, 2, 2]);
  assert.strictEqual(g.kept, true);
  assert.strictEqual(g.details.committed, 2);
  assert.strictEqual(g.details.maxActual, 2);
  console.log('PASS: grade keeps when all within cap');
}
{
  const c = commit(2).commitment;
  const g = sc.grade(c, [2, 3, 2]);
  assert.strictEqual(g.kept, false);
  assert.strictEqual(g.details.maxActual, 3);
  console.log('PASS: grade breaks when size exceeded');
}
{
  const g = sc.grade(fresh(), [99]);
  assert.strictEqual(g.kept, true, 'no commitment = always kept');
  console.log('PASS: grade kept with no commitment');
}

// Unlock reason recorded in grade
{
  const c = commit(2).commitment;
  const u = unlockC(c, 'Setup is high conviction, need 4').commitment;
  const s = sc.setSize(u, 4).commitment;
  const g = sc.grade(s, [4]);
  assert.strictEqual(g.kept, true, 'after unlock+set, new cap applies');
  assert.strictEqual(g.details.unlockReason, 'Setup is high conviction, need 4');
  console.log('PASS: grade records unlock reason');
}

console.log('\nAll size-commitment tests passed.');
