import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* Each target against a field's runways (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X): on the runway (a departure rolling
 * along it, or any other occupant), arriving to an end within arrivalSec, landing on a taxiway. */

const require = createRequire(import.meta.url);
const { runwayLayout } = require('../src/alerts/runway-layout.js');
const { occupancy } = require('../src/alerts/runway-occupancy.js');

const T05 = { lat: 36.99382, lon: 35.41255 }; const T23 = { lat: 37.01027, lon: 35.43963 };
const DATA = { runways: [{ id: '05/23', widthFt: 148, ends: { '05': { threshold: T05, headingTrue: 52.7 }, '23': { threshold: T23, headingTrue: 232.7 } } }],
  taxiways: [{ id: 'A', widthFt: 75, line: [{ lat: 36.9930, lon: 35.4160 }, { lat: 37.0080, lon: 35.4410 }] }] };
const L = runwayLayout('LTAG', DATA);
const CFG = { arrivalSec: 45, alignDeg: 30, rollingKt: 40 };
const mid = { lat: (T05.lat + T23.lat) / 2, lon: (T05.lon + T23.lon) / 2 };
const before05 = (nm) => ({ lat: T05.lat - nm * 0.0167 * Math.cos(52.7 * Math.PI / 180), lon: T05.lon - nm * 0.0167 * Math.sin(52.7 * Math.PI / 180) / Math.cos(37 * Math.PI / 180) });
const tgt = (over) => ({ trackId: '1', airborne: false, aglFt: 0, groundSpeedKt: 0, courseTrue: null, ...mid, ...over });

test('on the runway: rolling and aligned is a departure; stopped or crossing is an occupant', () => {
  const o = occupancy(L, [tgt({ trackId: 'd', groundSpeedKt: 90, courseTrue: 52 }), tgt({ trackId: 's' }), tgt({ trackId: 'x', groundSpeedKt: 15, courseTrue: 142 })], CFG);
  assert.deepEqual(o.onRunway.get('05/23').map(t => [t.trackId, t.role, t.end]), [['d', 'DEPARTING', 'LTAG/05'], ['s', 'OCCUPANT', undefined], ['x', 'OCCUPANT', undefined]]);
});

test('arriving: airborne, aligned with an end, within arrivalSec of the threshold', () => {
  const o = occupancy(L, [
    tgt({ trackId: 'a', ...before05(0.8), airborne: true, aglFt: 250, groundSpeedKt: 140, courseTrue: 53 }),
    tgt({ trackId: 'far', ...before05(4), airborne: true, aglFt: 1200, groundSpeedKt: 140, courseTrue: 53 }),
    tgt({ trackId: 'off', ...before05(0.8), airborne: true, aglFt: 250, groundSpeedKt: 140, courseTrue: 120 }),
  ], CFG);
  assert.deepEqual(o.arriving.get('05/23').map(a => [a.trackId, a.end]), [['a', 'LTAG/05']]);
});

test('landing on a taxiway: low, fast, over a taxiway and along it, not over a runway', () => {
  const twy = { lat: 37.0005, lon: 35.4285 };
  const o = occupancy(L, [tgt({ trackId: 't', ...twy, airborne: true, aglFt: 60, groundSpeedKt: 130, courseTrue: 53 })], CFG);
  assert.deepEqual(o.taxiwayLandings.map(t => [t.trackId, t.taxiway]), [['t', 'A']]);
  const slow = occupancy(L, [tgt({ trackId: 'g', ...twy, groundSpeedKt: 15, courseTrue: 53 })], CFG);
  assert.deepEqual(slow.taxiwayLandings, [], 'taxiing along it is what a taxiway is for');
});
