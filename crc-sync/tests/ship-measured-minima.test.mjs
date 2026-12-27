// The minima of two aircraft at one ship (CV NATOPS 4.3; src/ship/measured/minima.js), and what the conflict alert makes of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { minimaOf, isLowAllowed } = require('../src/ship/measured/minima.js');
const { findConflicts } = require('../src/alerts/conflict.js');

const jet = (rangeNm, phase = 'AIR', more = {}) => ({ ship: 'S', rangeNm, phase, isComing: phase !== 'AIR', leftAgoMin: null, ...more });

test('3 NM in her area, 2 on approach inside 12, 1.5 on final inside 5; 800 ft inside 12', () => {
  assert.deepEqual(minimaOf(jet(30), jet(20)), { lateralNm: 3, verticalFt: 1000 });
  assert.deepEqual(minimaOf(jet(11), jet(10)), { lateralNm: 3, verticalFt: 800 });
  assert.deepEqual(minimaOf(jet(11, 'AIR', { isComing: true }), jet(9, 'FINAL')), { lateralNm: 2, verticalFt: 800 });
  assert.deepEqual(minimaOf(jet(4.9, 'FINAL'), jet(3, 'FINAL')), { lateralNm: 1.5, verticalFt: 800 });
  assert.deepEqual(minimaOf(jet(13, 'AIR', { isComing: true }), jet(9, 'FINAL')), { lateralNm: 3, verticalFt: 1000 });
});

test('none in her pattern, against anybody of hers inside 5 NM; one just launched as well', () => {
  assert.equal(minimaOf(jet(1.5, 'PATTERN'), jet(2, 'FINAL')), 'NONE');
  assert.equal(minimaOf(jet(1.5, 'PATTERN'), jet(4)), 'NONE');
  assert.equal(minimaOf(jet(2, 'AIR', { leftAgoMin: 1 }), jet(1.5, 'PATTERN')), 'NONE');
  assert.equal(minimaOf(jet(2, 'AIR', { leftAgoMin: 1 }), jet(3, 'AIR', { leftAgoMin: 2 })), 'NONE');
  assert.deepEqual(minimaOf(jet(1.5, 'PATTERN'), jet(6)), { lateralNm: 3, verticalFt: 800 });
});

test('one that is not hers, or another ship\'s: the usual minima', () => {
  assert.equal(minimaOf(jet(5), null), null);
  assert.equal(minimaOf(jet(5), { ...jet(5), ship: 'T' }), null);
});

test('low is allowed on her final, in her pattern, within 2 NM and just after a launch', () => {
  for (const j of [jet(8, 'FINAL'), jet(2.5, 'PATTERN'), jet(1.9), jet(7, 'AIR', { leftAgoMin: 2 })]) assert.equal(isLowAllowed(j), true);
  for (const j of [jet(8), jet(12, 'AIR', { leftAgoMin: 4 }), null]) assert.equal(isLowAllowed(j), false);
});

test('the conflict alert asks: two on the final 1.8 NM apart are none, one stranger near them is', () => {
  const cfg = { lateralNm: 3, verticalFt: 1000, lookAheadSec: 60, stepSec: 2, minGroundSpeedKt: 50, minTrackAgeSec: 0 };
  const at = (id, nm) => ({ id, category: 1, lat: 34 - nm / 60, lon: 34, alt: 300, course: 0, groundSpeed: 65, verticalSpeed: 0 });
  const tracks = [at(1, 4.5), at(2, 2.7), at(3, 4.5)];
  tracks[2].lon = 34.045;
  const hers = { 1: jet(4.5, 'FINAL'), 2: jet(2.7, 'FINAL') };
  const pairs = (opts) => findConflicts(tracks, cfg, 1e6, opts).map(c => `${c.a}${c.b}`);
  assert.deepEqual(pairs({}), ['12', '13', '23']);
  assert.deepEqual(pairs({ minimaFor: (a, b) => minimaOf(hers[a.id] ?? null, hers[b.id] ?? null) }), ['13', '23']);
  assert.deepEqual(pairs({ minimaFor: () => 'NONE' }), []);
});
