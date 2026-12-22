// The needed and current heading on a PAR final (src/par/headings.js; docs/adr/0139, H164 FT-Q5; docs/adr/0190), the
// old monitor's cases on the new seam (`fieldWindOf` → { fromTrueDeg, speedKt }).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { HEADINGS_KEYS, neededHeading, headingsOf } = require('../src/par/headings.js');

const REF = { refLat: 36.99382, refLon: 35.41255, courseTrueDeg: 52.7 };
const seams = { variationAt: () => 5, convergenceAt: () => 0 };
const track = (extra = {}) => ({ lat: 36.95, lon: 35.35, heading: 50, course: 52, groundSpeed: 72, ...extra });

test('the needed heading holds the course in the field wind; the current is the aircraft\'s; both magnetic', () => {
  const tasKt = 140;
  const wcaDeg = Math.asin(20 / tasKt) * 180 / Math.PI;
  const hdgT = 52.7 + wcaDeg;
  const toward = (142.7 + 180) * Math.PI / 180;
  const gx = tasKt * Math.sin(hdgT * Math.PI / 180) + 20 * Math.sin(toward);
  const gy = tasKt * Math.cos(hdgT * Math.PI / 180) + 20 * Math.cos(toward);
  const course = Math.atan2(gx, gy) * 180 / Math.PI;
  const h = headingsOf({ ref: REF, track: track({ heading: hdgT + 3, course, groundSpeed: Math.hypot(gx, gy) / 1.943844 }),
    wind: { fromTrueDeg: 142.7, speedKt: 20 }, ...seams });
  assert.deepEqual(Object.keys(h), [...HEADINGS_KEYS]);
  assert.equal(h.needed, Math.round(52.7 + wcaDeg - 5));
  assert.equal(h.current, Math.round(hdgT + 3 - 5));
  assert.equal(h.windFromMagnetic, Math.round(142.7 - 5));
  assert.equal(h.windKt, 20);
});

test('DCS grid turns true by the convergence at the aircraft', () => {
  const h = headingsOf({ ref: REF, track: track({ heading: 50 }), wind: null, variationAt: () => 5, convergenceAt: () => 2 });
  assert.equal(h.current, 47);
});

test('no field wind (or no variation): no needed heading, never the course passed off as one; calm is the course', () => {
  assert.equal(headingsOf({ ref: REF, track: track(), wind: null, ...seams }).needed, null);
  assert.equal(headingsOf({ ref: REF, track: track(), wind: { fromTrueDeg: 100, speedKt: 10 }, variationAt: () => null, convergenceAt: () => 0 }).needed, null);
  const calm = headingsOf({ ref: REF, track: track(), wind: { fromTrueDeg: null, speedKt: 0 }, ...seams });
  assert.equal(calm.needed, 48, 'calm: the course, magnetic');
  assert.equal(calm.windFromMagnetic, null);
  assert.equal(calm.windKt, 0);
});

test('a unit DCS sent no heading for has no current heading, never 360; no track: every value null', () => {
  assert.equal(headingsOf({ ref: REF, track: track({ heading: null }), wind: null, ...seams }).current, null);
  assert.deepEqual(headingsOf({ ref: REF, track: null, wind: null, ...seams }), { needed: null, current: null, windFromMagnetic: null, windKt: null });
});

test('neededHeading: calm is the course; a headwind changes nothing; a crosswind stronger than the aircraft is no answer', () => {
  const calm = neededHeading({ courseTrueDeg: 52.7, windFromTrueDeg: 0, windKt: 0, trackTrueDeg: 52.7, gsKt: 140 });
  assert.ok(Math.abs(calm.headingTrueDeg - 52.7) < 1e-9);
  const head = neededHeading({ courseTrueDeg: 52.7, windFromTrueDeg: 52.7, windKt: 30, trackTrueDeg: 52.7, gsKt: 110 });
  assert.ok(Math.abs(head.headingTrueDeg - 52.7) < 1e-9);
  assert.ok(Math.abs(head.tasKt - 140) < 1e-9);
  const left = neededHeading({ courseTrueDeg: 5, windFromTrueDeg: 275, windKt: 20, trackTrueDeg: 5, gsKt: 140 });
  assert.ok(left.headingTrueDeg > 355);
  assert.equal(neededHeading({ courseTrueDeg: 0, windFromTrueDeg: 270, windKt: 90, trackTrueDeg: 90, gsKt: 80 }), null);
  assert.equal(neededHeading({ courseTrueDeg: 0, windFromTrueDeg: null, windKt: 10, trackTrueDeg: 0, gsKt: 100 }), null);
});
