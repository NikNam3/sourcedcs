import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* ATPA (STATE-MODEL-PLAN-S4-ALERTS Task 19; P/CG AUTOMATED TERMINAL PROXIMITY ALERT): the pairs on one final, ordered by
 * distance; for each follower the required minimum and the separation predicted when the leader is over the threshold;
 * CAUTION 45 s and WARNING 24 s before the predicted loss. */

const require = createRequire(import.meta.url);
const { atpaPairs, ATPA } = require('../src/alerts/atpa.js');

const on = (id, nm, gsKt, cwt) => ({ trackId: id, nm, gsKt, cwt });

test('the times are the P/CG\'s', () => assert.deepEqual([ATPA.cautionSec, ATPA.warningSec], [45, 24]));

test('a heavy leader at 3 NM, a fighter 5 NM behind and faster: loss predicted before the leader lands', () => {
  // C behind... K35R (C) leading an F16 (G): 3.5 NM wake. F16 at 8 NM, 180 kt; K35R at 3 NM, 140 kt.
  const [p] = atpaPairs([on('9', 8, 180, 'G'), on('7', 3, 140, 'C')], { radarNm: 3 });
  assert.deepEqual([p.leader, p.follower, p.requiredNm, p.distanceNm], ['7', '9', 3.5, 5]);
  // separation 5 - (40/3600) t; 3.5 is reached at t = 135 s, after the leader lands (77 s): no alert.
  assert.equal(p.level, null);
  const [q] = atpaPairs([on('9', 5.5, 200, 'G'), on('7', 3, 140, 'C')], { radarNm: 3 });
  // 2.5 NM now: lost already.
  assert.equal(q.level, 'WARNING');
  const [r] = atpaPairs([on('9', 7, 220, 'G'), on('7', 3, 140, 'C')], { radarNm: 3 });
  // 4 NM, closing 80 kt: 3.5 is reached at 22.5 s: WARNING.
  assert.equal(r.level, 'WARNING');
  const [s] = atpaPairs([on('9', 7.2, 200, 'G'), on('7', 3, 140, 'C')], { radarNm: 3 });
  // 4.2 NM, closing 60 kt: reached at 42 s, before the leader lands at 77 s: CAUTION.
  assert.equal(s.level, 'CAUTION');
});

test('only adjacent pairs, from the threshold out; a type without CWT is not monitored', () => {
  const pairs = atpaPairs([on('c', 9, 160, 'G'), on('a', 2, 140, 'G'), on('b', 5, 160, 'G')], { radarNm: 3 });
  assert.deepEqual(pairs.map(p => `${p.leader}>${p.follower}`), ['a>b', 'b>c']);
  assert.deepEqual(atpaPairs([on('b', 5, 160, null), on('a', 2, 140, 'G')], { radarNm: 3 }), []);
});
