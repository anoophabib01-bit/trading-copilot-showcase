'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ba = require('../bar-archive');

test('normalizeBar converts legacy seconds to ms and passes ms through', () => {
  const sec = ba.normalizeBar({ time: 1720000000, open: 1, high: 2, low: 0.5, close: 1.5 });
  assert.equal(sec.t, 1720000000000);
  assert.equal(sec.h, 2);
  const ms = ba.normalizeBar({ t: 1720000000000, o: 1, h: 2, l: 0.5, c: 1.5 });
  assert.equal(ms.t, 1720000000000);
});

test('appendToArchiveFile dedupes by t, later wins, counts new only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-archive-'));
  const fp = path.join(dir, 'MNQ', '1', '2026-09-05.jsonl');
  const a = ba.appendToArchiveFile(fp, [
    { t: 1720000000000, o: 1, h: 2, l: 0.5, c: 1.5 },
    { t: 1720000001000, o: 1.5, h: 2.5, l: 1, c: 2 },
  ]);
  assert.equal(a, 2);
  const b = ba.appendToArchiveFile(fp, [
    { t: 1720000001000, o: 2, h: 3, l: 1, c: 2.5 },
    { t: 1720000002000, o: 2.5, h: 3.5, l: 2, c: 3 },
  ]);
  assert.equal(b, 1);
  const all = ba.readArchive(dir, 'MNQ', '1', null, null);
  assert.equal(all.length, 3);
  assert.equal(all[1].h, 3);
  assert.deepEqual(all.map((x) => x.t), [1720000000000, 1720000001000, 1720000002000]);
});

test('readArchive filters by range across two day files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-archive-'));
  ba.appendToArchiveFile(path.join(dir, 'MNQ', '1', '2026-09-04.jsonl'), [{ t: 1725400000000, o: 1, h: 2, l: 0.5, c: 1.5 }]);
  ba.appendToArchiveFile(path.join(dir, 'MNQ', '1', '2026-09-05.jsonl'), [{ t: 1725486400000, o: 2, h: 3, l: 1, c: 2.5 }]);
  const out = ba.readArchive(dir, 'MNQ', '1', 1725400000000, 1725486400000);
  assert.equal(out.length, 2);
});

test('appendToArchiveFile: a failed write leaves the previous file intact (LOOP_CLOSURE_PLAN T4)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-archive-fail-'));
  const fp = path.join(dir, 'MNQ', '1', '2026-09-06.jsonl');
  ba.appendToArchiveFile(fp, [{ t: 1720000000000, o: 1, h: 2, l: 0.5, c: 1.5 }]);
  // Simulate a write that cannot complete: the target is read-only, so the
  // atomic rename fails (EPERM on Windows) AND the fallback plain write fails
  // (EPERM). The guarantee being pinned: the previous file is still intact,
  // parseable and identical — a truncated or empty rewrite would have
  // destroyed market history that TradingView will never re-serve.
  fs.chmodSync(fp, 0o444);
  try {
    ba.appendToArchiveFile(fp, [{ t: 1720000001000, o: 9, h: 9, l: 9, c: 9 }]);
  } finally {
    fs.chmodSync(fp, 0o666);
  }
  const rows = fs.readFileSync(fp, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(rows.length, 1, 'the failed write must not have replaced the file');
  assert.equal(rows[0].t, 1720000000000);
  assert.equal(rows[0].c, 1.5, 'the previous content must be intact and parseable');
});
