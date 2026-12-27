// Where an overflight is bound for (src/traffic/draw-destination.js), with the shipped airports and on its strip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { seeded, trafficKit } from './helpers/traffic-kit.mjs';

const require = createRequire(import.meta.url);
const { drawDestination } = require('../src/traffic/draw-destination.js');
const { loadTrafficSettings } = require('../src/traffic/settings.js');
const { bearingDeg, projectPos } = require('../src/geo.js');
const { createFlightMaker } = require('../src/traffic/make-flight.js');

const { destinations } = loadTrafficSettings({ env: {}, facilityIds: [] });
const HERE = { lat: 37, lon: 35 };
const wayTo = (deg) => { const [lat, lon] = projectPos(HERE.lat, HERE.lon, deg, 100 * 1852); return [HERE, { lat, lon }]; };

test('a destination lies ahead of the last fix, whichever way an airliner leaves', () => {
  const random = seeded(3);
  for (let deg = 0; deg < 360; deg += 10) {
    const fixes = wayTo(deg);
    const icao = drawDestination(random, destinations.civil, fixes);
    assert.ok(icao, `${deg}`);
    const off = Math.abs(((bearingDeg(fixes[1].lat, fixes[1].lon, ...destinations.civil[icao]) - deg + 540) % 360) - 180);
    assert.ok(off <= 42, `${deg}: ${icao} is ${off} off`);
  }
  assert.equal(drawDestination(random, { LTFM: [41.275, 28.752] }, wayTo(120)), null, 'none ahead');
});

test('the strip has the destination, its limit stays the last fix; one that is a field of ours is left out', () => {
  const typed = (destination) => {
    const texts = [];
    const make = createFlightMaker({ fleet: { add() {} }, hasField: (f) => f === 'QQQQ', canLand: () => true, log: { warn() {} },
      commands: { create: () => ({ ok: true, flightId: 'f1' }), enter: ({ text }) => { texts.push(text); return { ok: true }; }, end() {} } });
    make('C1', { callsign: 'THY643', type: 'A320', military: false, level: 350 }, { fixes: ['AAAAA', 'BBBBB'], start: HERE, hdg: 90, destination });
    return texts;
  };
  assert.deepEqual(typed('OMAA'), ['C VIA AAAAA BBBBB', 'C OMAA', 'C BBBBB', '350']);
  assert.deepEqual([typed('QQQQ'), typed(null)].map(t => t.length), [3, 3]);
});

test('an overflight made by the spawner says where it is bound for, and flies out over its last fix as before', () => {
  const seen = [];
  const k = trafficKit({ flights: 6, made: (id) => { const f = k.record(id).facts; seen.push({ ...f.clearance.values, last: f.lateral.values.route.at(-1) }); } });
  k.run(1800);
  assert.ok(seen.length >= 4, String(seen.length));
  assert.ok(seen.some(s => s.destination !== null), JSON.stringify(seen));
  for (const s of seen) assert.equal(s.limit, s.last);
});
