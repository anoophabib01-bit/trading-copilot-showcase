test('the fast-confirm asks ONE typed question and gates on the firm band', () => {
  assert.ok(srv.includes('async function oversizeJevFastConfirm('), 'oversizeJevFastConfirm missing');
  const i = srv.indexOf('async function oversizeJevFastConfirm(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes('position_genuine'), 'the typed question is missing');
  assert.ok(block.includes("type: 'noul'"), 'it must be a noul — one call, one answer');
  assert.ok(block.includes('jevFirmBand'), 'the firm band gate is missing');
  assert.ok(block.includes('v < firm'), 'an uncertain answer must fall back to the slow path');
});

test('a FIRM yes still requires a fresh re-read at the SAME size', () => {
  const i = srv.indexOf('async function oversizeJevFastConfirm(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes("callTool('trading_get_positions'"), 'no fresh positions read — a fast act would act on a stale read');
  assert.ok(block.includes('Number(fresh.size) !== Number(sizeSeen)'), 'a changed size must abort the fast path');
});

test('the fast path bumps confirmation and re-enters the SAME act path', () => {
  const i = srv.indexOf('async function oversizeJevFastConfirm(');
  const block = srv.slice(i, i + 2600);
  assert.ok(block.includes('confirmCount: Number(cfg.confirmReads)'), 'the confirmation must be satisfied, not hand-edited around the guard');
  assert.ok(block.includes('enforceOversizeGuard(freshRows)'), 'it must re-enter the same enforcement path — no second order path');
});

test('the hook fires only on the FIRST read of an oversize, once per episode', () => {
  const i = srv.indexOf('JEV FAST-CONFIRM (2026-09-23)');
  assert.ok(i > 0, 'the hook is missing');
  const block = srv.slice(i, i + 1400);
  assert.ok(block.includes('confirmCount) === 1'), 'it must fire on the first read only');
  assert.ok(block.includes('oversizeJevAskKey !== askKey'), 'one ask per (symbol, size) episode');
  assert.ok(block.includes('cfg.jevConfirm && cfg.canAct'), 'alarm-only sessions must not pay for a Jev call');
});
test('the reduction re-reads positions BEFORE submitting (the double-close fix)', () => {
  const i = srv.indexOf('THE FINAL CHECK (2026-09-23)');
  assert.ok(i > 0, 'the final check is missing');
  // WINDOW RE-ANCHORED 2026-09-29. This sliced a fixed 2200 chars, which fitted
  // the block as written on 2026-09-23. The CLOSE-ONLY-IF-STILL-OVERSIZE layer
  // (2026-09-25, added after the phantom close) put ~25 lines between the
  // re-read and the submit, pushing placeMarketOrder out to +3331 — so this
  // test went red against code it had in fact made STRONGER. Anchoring on the
  // block's own end instead of a character count means the next insertion
  // cannot break it the same way.
  const end = srv.indexOf('evidence.submitted', i);
  assert.ok(end > i, 'the end of the reduction block moved — re-anchor this test');
  const block = srv.slice(i, end);
  const readAt = block.indexOf("callTool('trading_get_positions'");
  const placeAt = block.indexOf('placeMarketOrder({');
  assert.ok(readAt !== -1 && placeAt !== -1, 'both halves must be present');
  assert.ok(readAt < placeAt, 'the re-read must come BEFORE the order is placed');
  assert.ok(block.includes('NOTHING SENT'), 'an aborted reduction must say NOTHING SENT');
  // The 2026-09-23 literal `Number(finalPos.size) !== Number(pos.size)` is gone
  // on purpose: 2026-09-25 replaced that single comparison with three conditions
  // that must ALL hold before anything is sent. Pin the guarantee, not the old
  // spelling — and never relax server.js to match an older assertion here.
  assert.ok(block.includes('stillOversize'), 'the reduction must require a position STILL over the cap');
  assert.ok(block.includes('sideUnchanged'), 'a flipped position must abort — same side as the decision');
  assert.ok(block.includes('liveReduceBy'), 'the reduction must be recomputed from the FRESH read, not the stale size');
});

test('the final check uses the same path — no second order path was added', () => {
  const i = srv.indexOf('async function oversizeJevFastConfirm(');
  const j = srv.indexOf('function scheduleFeedIntegrityProtocol(');
  assert.ok(i > 0 && j > i, 'region markers must straddle the guard block');
  const region = codeOnly(srv.slice(i, j));
  const gwCalls = region.split('placeMarketOrder(').length - 1;
  assert.strictEqual(gwCalls, 1, 'exactly ONE order call may exist across the whole guard — the final check and Jev both feed it');
});
test('rules.json ships jevConfirm ON with a firm band', () => {
  assert.strictEqual(rules.oversizeGuard.jevConfirm, true, 'Anoop: everything built ships ON');
  assert.strictEqual(rules.oversizeGuard.jevFirmBand, 0.75);
});
