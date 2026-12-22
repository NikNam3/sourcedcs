import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The CWT wake minima on approach (JO 7110.65 TBL 5-5-4, read 2026-12-21) and the radar minimum (5-5-4 a). */

const require = createRequire(import.meta.url);
const { wakeNm, requiredNm } = require('../src/alerts/wake-minima.js');

test('TBL 5-5-4 on approach: a few cells, and the blanks (no wake minimum)', () => {
  assert.equal(wakeNm('A', 'B'), 5);
  assert.equal(wakeNm('B', 'I'), 6);
  assert.equal(wakeNm('C', 'G'), 3.5);
  assert.equal(wakeNm('D', 'H'), 6);
  assert.equal(wakeNm('F', 'I'), 4);
  assert.equal(wakeNm('G', 'G'), null);
  assert.equal(wakeNm('C', 'C'), null);
});

test('the required minimum is the larger of wake and radar; no CWT for either: none', () => {
  assert.equal(requiredNm('C', 'G', 3), 3.5);
  assert.equal(requiredNm('G', 'G', 3), 3);
  assert.equal(requiredNm(null, 'G', 3), null);
  assert.equal(requiredNm('G', null, 3), null);
});
