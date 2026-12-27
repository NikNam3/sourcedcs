// A ship on the radar maps (maps/ship-features.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, look, placeOf } from './helpers/ship-kit.mjs';
import { ATC_PALETTES, atcDisplay } from '../app/public/js/atc-scope.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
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

test('a Center map names her aircraft by its side number only while one of her Positions has the flight', () => {
  const namedWhile = (holder) => {
    const f = load((x) => {
      const id = x.snapshot.shipAircraft.find(a => a.side === '405').flightId, record = x.snapshot.records.find(r => r.id === id);
      record.facts.control.values.holder = holder;
      record.bindings.track = '7';
    });
    setFacilityTopology([{ facilityId: 'CARRIER', displayOrder: 1, positions: [], decks: f.decks, ships: [{ ship: 'CVN72', at: null, positions: ['CV_MARSHAL', 'CV_STRIKE'] }] }]);
    const contact = { id: '7', domain: 'AIR', onGround: false, scheme: 'TACTICAL', sources: ['SSR'], lat: 34, lon: 34, label: { callsign: 'DODGE11' }, altitude: { ft: 9000, source: 'MODE_C' } };
    return JSON.stringify(atcDisplay('7', contact, 1, ATC_PALETTES.CENTER).lines);
  };
  assert.match(namedWhile('CV_MARSHAL'), /"405"/);
  assert.match(namedWhile('LTAA15L'), /"DODGE11"/);
});
