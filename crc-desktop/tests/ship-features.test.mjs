// A ship on the radar maps (maps/ship-features.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, look, placeOf } from './helpers/ship-kit.mjs';
import { shipFeatures } from '../app/public/js/maps/ship-features.js';
import { awayFrom, milesOf } from '../app/public/js/panels/ship/radar/sea-plane.js';
import { RADAR_COLOURS } from '../app/public/js/maps/radar-colours.js';

const box = (at, w, e, half = 2) => [[w, -half], [e, -half], [e, half], [w, half]].map(([lon, lat]) => [at.lon + lon, at.lat + lat]);
const drawn = (rings) => shipFeatures([look()], rings, RADAR_COLOURS).features;
const is = (list, kind) => list.filter(f => f.properties.is === kind);

test('her symbol says her Case, course and speed; one nobody sees is not drawn', () => {
  load();
  const [ship] = is(drawn(new Map()), 'ship');
  assert.equal(ship.properties.text, 'CVN72 C1 BRC 265\n265 N18');
  load(f => { f.picture.at = null; });
  assert.deepEqual(drawn(new Map()), []);
});

test('her airspace: 50 NM, only where the areas it is limited to reach', () => {
  load();
  const { at } = look().picture, area = (rings) => is(drawn(rings), 'line').filter(f => f.properties.colour === RADAR_COLOURS.tma);
  assert.deepEqual(area(new Map()), []);
  const [whole] = area(new Map([['FACSFAC', box(at, -2, 2)]]));
  for (const [lon, lat] of whole.geometry.coordinates) assert.ok(Math.abs(milesOf(awayFrom(at, { lat, lon })) - 50) < 0.1);
  const half = area(new Map([['FACSFAC', box(at, 0, 2)]])).flatMap(f => f.geometry.coordinates);
  assert.ok(half.length > 80 && half.every(([lon]) => lon >= at.lon));
});

test('the marshal radial, once they come back by instruments', () => {
  load();
  assert.deepEqual(is(drawn(new Map()), 'name'), []);
  load(f => { placeOf(f).facts.flyingCase.state = 'CASE_3'; });
  assert.deepEqual(is(drawn(new Map()), 'name').map(f => f.properties.text), ['MARSHAL 076']);
});
