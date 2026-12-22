import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The approach path monitor (STATE-MODEL-PLAN-S4-ALERTS Task 16; STARS MSAW's APM): on final to an end with a published
 * glidepath, between the FAF (else fromNm) and toNm, more than belowDeg under it. The reference is the ILS (LTAG 05 and
 * 23: 3.00 deg, TCH 50 ft), never the VGSI. A fighter aiming at the threshold flies ~50 ft under the glidepath and must
 * pass. */

const require = createRequire(import.meta.url);
const { approachPathOf, APPROACH_PATH } = require('../src/alerts/approach-path.js');

const CFG = { fromNm: 10, toNm: 1, belowDeg: 0.75 };
const GP = { angleDeg: 3, tchFt: 50 };
const FT_PER_NM = 6076.12;
const onGlidepath = (nm) => 50 + nm * FT_PER_NM * Math.tan(3 * Math.PI / 180);
const aimingAtThreshold = (nm) => nm * FT_PER_NM * Math.tan(3 * Math.PI / 180); // the glidepath shifted 50 ft down

test('the numbers let a threshold-aiming jet pass: toNm at least 1 NM, belowDeg well beyond 0.4 and not PAR\'s 0.5', () => {
  assert.ok(APPROACH_PATH.minToNm >= 1);
  assert.ok(CFG.toNm >= APPROACH_PATH.minToNm && CFG.belowDeg > 0.5);
});

test('a jet aiming at the threshold flies the whole final with no alert', () => {
  for (let nm = 10; nm >= 0.3; nm -= 0.1) {
    assert.equal(approachPathOf({ finalNm: nm, fafNm: null, heightFt: aimingAtThreshold(nm), glidepath: GP }, CFG), null, `${nm.toFixed(1)} NM`);
  }
});

test('on the glidepath: none; far below it inside the window: an alert; outside the window: none', () => {
  assert.equal(approachPathOf({ finalNm: 5, fafNm: null, heightFt: onGlidepath(5), glidepath: GP }, CFG), null);
  const low = approachPathOf({ finalNm: 5, fafNm: null, heightFt: onGlidepath(5) - 500, glidepath: GP }, CFG);
  assert.ok(low && low.belowDeg > 0.75, JSON.stringify(low));
  assert.equal(approachPathOf({ finalNm: 0.8, fafNm: null, heightFt: 0, glidepath: GP }, CFG), null, 'inside toNm');
  assert.equal(approachPathOf({ finalNm: 12, fafNm: null, heightFt: 0, glidepath: GP }, CFG), null, 'beyond fromNm');
  assert.equal(approachPathOf({ finalNm: 7, fafNm: 6, heightFt: 0, glidepath: GP }, CFG), null, 'outside the FAF');
  assert.ok(approachPathOf({ finalNm: 5, fafNm: 6, heightFt: 0, glidepath: GP }, CFG), 'inside the FAF');
  assert.equal(approachPathOf({ finalNm: 5, fafNm: null, heightFt: 0, glidepath: null }, CFG), null, 'no glidepath: no APM');
});
