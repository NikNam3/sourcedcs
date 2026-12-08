import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// The sync counter every synced store follows (src/efsp/sync/sync-log.js) and the kept families' replay cache. The
// Board's ring, touched set and delta resync went with the Board (STATE-MODEL-PLAN-S2 Task 15).
const require = createRequire(import.meta.url);
const crypto = require('crypto');
const { SyncLog } = require('../src/efsp/sync/sync-log.js');

test('advance moves the seq by one and answers it; a log that asked for no epoch has none and mints none', () => {
  const orig = crypto.randomUUID;
  let n = 0;
  crypto.randomUUID = () => `uuid-${++n}`;
  try {
    const log = new SyncLog();
    assert.equal(log.seq, 0);
    assert.equal(log.advance(), 1);
    assert.equal(log.advance(), 2);
    assert.equal(log.seq, 2);
    assert.equal(log.epoch, null);
    assert.equal(n, 0, 'no randomUUID call');
  } finally {
    crypto.randomUUID = orig;
  }
});

test('the epoch is minted once on construction and once per newEpoch(); newEpoch() keeps the seq (W5-3)', () => {
  const orig = crypto.randomUUID;
  let n = 0;
  crypto.randomUUID = () => `uuid-${++n}`;
  try {
    const log = new SyncLog({ epoch: true });
    assert.equal(n, 1);
    assert.equal(log.epoch, 'uuid-1');
    log.advance();
    log.advance();
    log.newEpoch();
    assert.equal(n, 2);
    assert.equal(log.epoch, 'uuid-2');
    assert.equal(log.seq, 2);
  } finally {
    crypto.randomUUID = orig;
  }
});

test('the families\' replay cache: kind|cmid keys, unknown kind throws, absent fields stay undefined, id null, cap evicts oldest', () => {
  const { ReplayCache } = require('../src/efsp/sync/replay-cache.js');
  const cache = new ReplayCache({ cap: 2 });
  assert.equal(cache.get('nonsense', ''), null, 'an empty cmid returns before the kind check');
  cache.set('nonsense', '', { ok: true });
  assert.throws(() => cache.get('nonsense', 'x'), /unknown kind nonsense/);
  assert.throws(() => cache.set('nonsense', 'x', { ok: true }), /unknown kind nonsense/);
  cache.set('airspace', 'x', { ok: 1, reason: undefined, extra: 'dropped' });
  const rec = cache.get('airspace', 'x');
  assert.deepEqual(Object.keys(rec), ['ok', 'reason', 'detail', 'warning', 'id']);
  assert.equal(rec.ok, true);
  assert.equal(rec.reason, undefined);
  assert.equal(rec.id, null);
  assert.ok(Object.isFrozen(rec));
  assert.equal(JSON.stringify(rec), '{"ok":true,"id":null}');
  assert.equal(cache.get('frequency', 'x'), null, 'kinds do not share a cmid');
  cache.set('frequency', 'x', { ok: false, reason: 'R', id: 'i' });
  cache.set('airspace', 'y', { ok: true });
  assert.equal(cache.size, 2);
  assert.equal(cache.get('airspace', 'x'), null, 'the oldest went');
  assert.equal(cache.get('frequency', 'x').id, 'i');
});
