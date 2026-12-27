// The time and the spacing of jets on their way back (src/ship/measured/on-way.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { lateMin, gapsOf, rejoinNm } = createRequire(import.meta.url)('../src/ship/measured/on-way.js');
const MIN = 60_000;
const jet = (more) => ({ state: 'CHECKED_IN', approachAt: 10 * MIN, commencedAt: null, now: 0, rangeNm: 21, bearingDeg: 80, kt: 300, hold: { bearingDeg: 80, nm: 21 }, ...more });

test('late: by the way still to its holding point, never early; on its way down by when it left', () => {
  assert.equal(lateMin(jet()), 0);
  assert.equal(lateMin(jet({ rangeNm: 81 })), 2);       // 60 NM at 300 kt are 12 minutes
  assert.equal(lateMin(jet({ rangeNm: 21, bearingDeg: 260 })), 0); // 42 NM: 8.4 minutes
  assert.equal(lateMin(jet({ rangeNm: 81, kt: 0 })), 4); // as if it flew 250 kt
  assert.equal(lateMin(jet({ state: 'COMMENCED', commencedAt: 9 * MIN })), -1);
  assert.equal(lateMin(jet({ state: 'ESTABLISHED' })), null);
  assert.equal(lateMin(jet({ approachAt: null })), null);
  assert.equal(lateMin(jet({ hold: null })), null);
});

test('gaps: from the nearest on; tight unless height keeps them apart; none when far apart', () => {
  const at = (id, behindNm, altFt) => ({ id, behindNm, altFt });
  assert.deepEqual(gapsOf([at('b', 6, 1200), at('a', 4.5, 1200), at('c', 8, 1200), at('d', 17, 5000)]).map(g => [g.aheadId, g.id, g.nm, g.isTight]), [['a', 'b', 1.5, true], ['b', 'c', 2, false]]);
  assert.equal(gapsOf([at('a', 12, 4000), at('b', 14, 5000)])[0].isTight, false);
  assert.equal(gapsOf([at('a', 12, 4000), at('b', 14, 4900)])[0].isTight, true);
  assert.deepEqual(gapsOf([at('a', 3, 1000)]), []);
});

test('one that goes round again counts as far out as it takes to be back', () => {
  const at = (behindNm, acrossM) => rejoinNm({ behindNm, acrossM });
  assert.equal(at(0, 0), 14.2);          // 4 ahead, round, 8 down, round: 18.9 NM
  assert.equal(at(0, -4000), 8);         // abeam: 4 down and round
  assert.ok(at(4, -4000) < at(0, -4000) && at(0, -4000) < at(-3, -4000) && at(-3, -4000) < at(-3, 0));
});
