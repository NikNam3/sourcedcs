import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/* ARV (STATE-MODEL-PLAN-S4-ALERTS Task 14; STARS Arrival Runway / wrong-runway alert, TC-17-61): a flight cleared for an
 * approach or to land on end E but lined up with another end within volumeNm. Shown by track control and the field's LC. */

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createArrivalRunwayKind } = require('../src/alerts/arrival-runway.js');

const FIX = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (n) => ({ config: JSON.parse(fs.readFileSync(path.join(FIX, `efsp-facility-${n}.json`), 'utf8')) });
const directory = createDirectory([read('incirlik'), read('konya'), read('center')]);
// LTAN: 05/23 crosses 18/36 (the Konya fixture). A flight 3 NM south of 36's threshold, heading north, 1500 ft.
const T36 = { lat: 36.99, lon: 35.42609 };
const TRACK = { id: 9, category: 1, lat: T36.lat - 3 / 60, lon: T36.lon, alt: 500, course: 0, groundSpeed: 70 };
const flight = (surface, lateral) => ({ id: 'f1', callsign: 'VIPER11', facts: { surface, lateral } });
const landing = (end) => ({ state: 'CLEARED_TO_LAND', values: { runwayEnd: end } });
const approach = (end) => ({ state: 'APPROACH_CLEARED', values: { approach: { type: 'ILS', runwayEnd: end } } });
const ROUTE = { state: 'ROUTE', values: {} };
const TAXI = { state: 'AIRBORNE', values: {} };

function find(f, track = TRACK) {
  const kind = createArrivalRunwayKind({ directory, flightOfTrack: (id) => (String(id) === '9' ? f : null), missionData: () => ({ airports: [] }),
    convergenceAt: () => 0, config: { volumeNm: 6 } });
  return kind.find([track]);
}

test('cleared to land on 05 and lined up with 36: ARV, shown at the flight\'s track control and LTAN\'s LC', () => {
  const [r] = find(flight(landing('LTAN/05'), ROUTE));
  assert.deepEqual([r.alert.kind, r.alert.cleared, r.alert.aligned, r.alert.callsign], ['ARV', 'LTAN/05', 'LTAN/36', 'VIPER11']);
  assert.deepEqual(r.alert.tracks, ['9']);
  assert.deepEqual(r.flights, ['f1']);
  const lc = directory.positionsWithRole('LC').filter(p => directory.fieldsOf(p).includes('LTAN'));
  assert.deepEqual([...r.positions], lc);
});

test('an approach clearance names the end too; lined up with the cleared end, beyond the volume, or nothing cleared: none', () => {
  assert.equal(find(flight(TAXI, approach('LTAN/05'))).length, 1);
  assert.equal(find(flight(TAXI, approach('LTAN/36'))).length, 0, 'the end it is cleared to');
  assert.equal(find(flight(TAXI, approach('LTAN/05')), { ...TRACK, lat: T36.lat - 8 / 60 }).length, 0, '8 NM out, beyond 6');
  assert.equal(find(flight(TAXI, ROUTE)).length, 0, 'no runway cleared');
  assert.equal(find(null).length, 0, 'no flight');
});
