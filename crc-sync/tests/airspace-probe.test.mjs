import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The airspace probe (STATE-MODEL-PLAN-S4-ALERTS Task 17; ERAM's airspace probe, JO 7110.65 9-3-2): along the cleared
 * path at the assigned altitude, within lookAheadMin, the first active airspace the flight needs and has no entry for,
 * widened by 9-3-2's minima (3 NM, 6 above FL600; 500 ft, 1,000 ft above FL290). */

const require = createRequire(import.meta.url);
const { probe, minimaOf } = require('../src/alerts/airspace-probe.js');

// R2501: a box 37.2-37.4 N, 35.4-35.6 E, hot 100-250 (hundreds), a BLOCK airspace.
const inBox = (p) => p.lat >= 37.2 && p.lat <= 37.4 && p.lon >= 35.4 && p.lon <= 35.6;
const area = { id: 'R2501', rule: 'BLOCK', hot: [{ lo: 100, hi: 250 }] };
const ctx = (over = {}) => ({ airspaces: [area], inOutline: (id, p) => inBox(p), entered: new Set(), lookAheadMin: 5, stepSec: 30, ...over });
const start = { lat: 37.0, lon: 35.5 };

test('9-3-2 minima', () => {
  assert.deepEqual(minimaOf(150), { lateralNm: 3, verticalFt: 500 });
  assert.deepEqual(minimaOf(330), { lateralNm: 3, verticalFt: 1000 });
  assert.deepEqual(minimaOf(650), { lateralNm: 6, verticalFt: 1000 });
});

test('heading north at 360 kt at 150: R2501 in about 2 minutes (its edge less 3 NM)', () => {
  const hit = probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 15000 }, ctx());
  assert.equal(hit.airspace, 'R2501');
  assert.ok(hit.minutes >= 1 && hit.minutes <= 3, JSON.stringify(hit));
});

test('none: with an entry, above the block beyond the vertical minimum, cold, or too far for the look-ahead', () => {
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 15000 }, ctx({ entered: new Set(['R2501']) })), null);
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 25600 }, ctx()), null, '600 ft above 250, minimum 500');
  assert.ok(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 25400 }, ctx()), 'within 500 ft of the block top');
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 15000 }, ctx({ airspaces: [{ ...area, hot: [] }] })), null, 'cold');
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 60, altFt: 15000 }, ctx()), null, 'beyond 5 minutes');
  assert.equal(probe({ ...start, courseTrue: 180, groundSpeedKt: 360, altFt: 15000 }, ctx()), null, 'flying away');
});

test('a prohibited area is active at every altitude it covers; one needing no permission is not probed', () => {
  const p = { id: 'P1', rule: 'PROHIBITED', hot: [], band: { lo: 1, hi: 200 } };
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 15000 }, ctx({ airspaces: [p] })).airspace, 'P1');
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 20600 }, ctx({ airspaces: [p] })), null, 'above it');
  assert.equal(probe({ ...start, courseTrue: 0, groundSpeedKt: 360, altFt: 15000 }, ctx({ airspaces: [{ ...p, rule: { none: 'x' } }] })), null);
});
