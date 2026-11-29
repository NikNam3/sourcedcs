import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { loadUtcOffsets } from '../src/refdata/theaters.ts';

test('the real theaters.json gives Syria +3 and Normandy 0', () => {
  const offsets = loadUtcOffsets({});
  assert.equal(offsets.get('Syria'), 3);
  assert.equal(offsets.get('Normandy'), 0);
});

test('a REFDATA_DIR with no theaters.json is an error naming the path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sot-refdata-'));
  try {
    assert.throws(
      () => loadUtcOffsets({ REFDATA_DIR: dir }),
      (error: unknown) => error instanceof Error && error.message.includes(join(dir, 'theaters.json')),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
