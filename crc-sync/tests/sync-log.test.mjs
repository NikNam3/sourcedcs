import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// The sync counter every synced store follows (src/flight-runtime/store/sync-log.js) and the kept families' replay cache. The
// Board's ring, touched set and delta resync went with the Board (STATE-MODEL-PLAN-S2 Task 15).
const require = createRequire(import.meta.url);
const crypto = require('crypto');
const { SyncLog } = require('../src/flight-runtime/store/sync-log.js');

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

