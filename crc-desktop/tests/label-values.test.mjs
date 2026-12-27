/* What an opened label's popups are made of (docs/adr/0203): the way ahead with its times, and a heading drawn on the map. */
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';
import { turnToward } from '../app/public/js/maps/heading-turn.js';
import { routeAheadOf, routeFeatures, routeTimes } from '../app/public/js/maps/route-times.js';
import { applyFlightSnapshot } from '../app/public/js/panels/flight/flight-store.js';
import { tracks } from '../app/public/js/picture.js';

const NOW = Date.UTC(2026, 0, 1, 17, 0);
const PLACES = [{ name: 'LTAG', lat: 36, lon: 35 }, { name: 'KEMER', lat: 37, lon: 35 }, { name: 'ERGEP', lat: 38, lon: 35 }];
const at = { lat: 36.5, lon: 35, speedMs: 111_195 / 600 }; // a degree of latitude in ten minutes

test('the fixes ahead, each with its time along the route, not those behind', () => {
  assert.deepEqual(routeTimes(PLACES, 'KEMER', at, NOW).map(p => [p.name, p.time]), [['KEMER', '1705'], ['ERGEP', '1715']]);
  assert.deepEqual(routeTimes(PLACES, 'ERGEP', at, NOW).map(p => p.time), ['1715'], 'direct to it, not by way of KEMER');
});

test('no next fix, or one nobody has: nothing; hardly moving: no times', () => {
  assert.deepEqual(routeTimes(PLACES, null, at, NOW), []);
  assert.deepEqual(routeTimes(PLACES, 'NOWHERE', at, NOW), []);
  const still = routeTimes(PLACES, 'KEMER', { ...at, speedMs: 0 }, NOW);
  assert.deepEqual(still.map(p => p.time), ['', '']);
  assert.deepEqual(routeFeatures(at, still, '#fff').slice(1).map(f => f.properties.label), ['KEMER\n30', 'ERGEP\n90']);
});

test('a route is drawn from the aircraft over the fixes ahead, each with its time and the miles to it', () => {
  const [line, ...fixes] = routeFeatures(at, routeTimes(PLACES, 'KEMER', at, NOW), '#5fe3f2');
  assert.deepEqual(line.geometry.coordinates, [[35, 36.5], [35, 37], [35, 38]]);
  assert.deepEqual(fixes.map(f => f.properties), [{ color: '#5fe3f2', label: 'KEMER\n1705 30' }, { color: '#5fe3f2', label: 'ERGEP\n1715 90' }]);
  assert.deepEqual(routeFeatures(at, [], '#fff'), []);
});

test('a drawn heading is magnetic, to 5 degrees, north is 360, and its line lies on it', () => {
  const from = { lat: 37, lon: 35 }, less6 = (deg) => Math.round(deg - 6 + 360) % 360;
  const east = turnToward(from, { lat: 37, lon: 36 }, less6); // 90 true, about 84 magnetic
  assert.equal(east.heading, 85);
  assert.ok(east.to.lat < 37 && east.to.lat > 36.97, 'a degree to the right of the pointer');
  assert.equal(turnToward(from, { lat: 38, lon: 35 }, () => 358).heading, 360);
  assert.equal(turnToward(from, { lat: 38, lon: 35 }, () => 2).heading, 360);
  assert.equal(turnToward(from, { lat: 38, lon: 35 }, () => null), null, 'the variation is not known: no heading');
});

test('the way crc-sync sends is the one drawn: down the approach to the runway', () => {
  const way = [{ name: null, lat: 36.8, lon: 35 }, { name: 'TAMOR', lat: 37, lon: 35 }, { name: '05', lat: 37.1, lon: 35 }];
  const record = { id: 'f1', callsign: 'RCH1', bindings: { track: 'sim:f1' }, life: { state: 'ACTIVE' }, facts: {}, ahead: { fix: null, position: null, way } };
  applyFlightSnapshot({ flightSeq: 1, flightEpoch: 'e', hats: [], records: [record], relations: [], requests: [], shipAircraft: [], ways: [], items: [], places: [], views: {}, sections: {}, options: {} });
  tracks.set('sim:f1', { id: 'sim:f1', lat: 36.5, lon: 35 });
  const ahead = routeAheadOf('sim:f1');
  assert.deepEqual(ahead.map(p => p.name), [null, 'TAMOR', '05']);
  const [line, ...fixes] = routeFeatures(at, ahead, '#fff');
  assert.equal(line.geometry.coordinates.length, 4);
  assert.equal(fixes.length, 2, 'a place on an arc has no mark');
  tracks.delete('sim:f1');
});
