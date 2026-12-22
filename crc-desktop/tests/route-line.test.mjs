/* The selected strip's route on the map (STATE-MODEL-PLAN-S3 Task 11). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { routeLine } from '../app/public/js/route-line.js';

const mission = { waypoints: [{ name: 'KOZAN', lat: 37.4, lon: 35.8 }, { name: 'NOWHERE' }], airports: [{ icao: 'LTAG', name: 'Incirlik', lat: 37, lon: 35.4 }, { name: 'Hatay', lat: 36.3, lon: 36.2 }] };
const points = (names, m = mission) => routeLine(names, m).features.map(f => f.geometry.coordinates);

test('the names the mission knows, in order; an airway, an unknown fix and one without a place are left out', () => {
  assert.deepEqual(points(['LTAG', 'UL9', 'KOZAN', 'NOWHERE', 'XXXXX', 'HATAY']), [[[35.4, 37], [35.8, 37.4], [36.2, 36.3]]]);
});

test('no line for fewer than two known places, no route or no mission', () => {
  assert.deepEqual([points(['LTAG', 'XXXXX']), points([]), points(['LTAG', 'KOZAN'], null)], [[], [], []]);
});
