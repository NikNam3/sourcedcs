/* Where a route's names are (STATE-MODEL-PLAN-S3 Task 11). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { routePlaces } from '../app/public/js/route-line.js';

const mission = { waypoints: [{ name: 'KOZAN', lat: 37.4, lon: 35.8 }, { name: 'NOWHERE' }], airports: [{ icao: 'LTAG', name: 'Incirlik', lat: 37, lon: 35.4 }, { name: 'Hatay', lat: 36.3, lon: 36.2 }] };
const points = (names, m = mission) => routePlaces(names, m).map(p => [p.lon, p.lat]);

test('the names the mission knows, in order; an airway, an unknown fix and one without a place are left out', () => {
  assert.deepEqual(points(['LTAG', 'UL9', 'KOZAN', 'NOWHERE', 'XXXXX', 'HATAY']), [[35.4, 37], [35.8, 37.4], [36.2, 36.3]]);
});

test('no route or no mission: no places', () => {
  assert.deepEqual([points([]), points(['LTAG', 'KOZAN'], null)], [[], []]);
});

test('a published point is found, and the mission\'s place wins', () => {
  const published = [{ name: 'QQAAA', lat: 38, lon: 36 }, { name: 'KOZAN', lat: 1, lon: 1 }];
  assert.deepEqual(routePlaces(['KOZAN', 'qqaaa'], mission, published).map(p => [p.lon, p.lat]), [[35.8, 37.4], [36, 38]]);
});

test('a name twice in the mission: the first one, as on the server', () => {
  const twice = { waypoints: [{ name: 'MANAZ', lat: 37, lon: 35 }, { name: 'manaz', lat: 39, lon: 39 }, { name: 'KOZAN', lat: 37.4, lon: 35.8 }] };
  assert.deepEqual(points(['MANAZ', 'KOZAN'], twice), [[35, 37], [35.8, 37.4]]);
});
