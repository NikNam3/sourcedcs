// Every mission airport's observation (V26-PLAN-4A step 3): field-weather.js over the mission's airports with an ICAO,
// worked out again only when the weather or the airports change, or after a minute (the variation moves with the date).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFieldObservations } = require('../src/sim/field-observations.js');

const WEATHER = {
  missionId: 'm1', wind: { fromDegTrue: 270, speedMps: 5, turbulenceMps: 0 }, visibilityM: 80000, fog: null, dust: null,
  temperatureSeaLevelC: 20, qnhHpa: 1013.25, sky: { state: 'OK', layers: [], precipitation: 'NONE' },
};
const AIRPORTS = [{ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4, elev: 60 }, { name: 'Strip', icao: null, lat: 36, lon: 36, elev: 0 }];

function kit() {
  const s = { weather: WEATHER, airports: AIRPORTS, now: 0, calls: 0 };
  const obs = createFieldObservations({
    weather: () => s.weather, airports: () => s.airports, wallClock: { now: () => s.now },
    magneticAt: (trueDeg) => { s.calls += 1; return trueDeg - 5; },
  });
  return { s, obs };
}

test('an airport with an ICAO has its observation and its airport; one without, or no weather, has none', () => {
  const { s, obs } = kit();
  assert.equal(obs.of('LTAG').wind.fromMagnetic, 265);
  assert.deepEqual(obs.airportOf('LTAG'), AIRPORTS[0]);
  assert.equal(obs.of('Strip'), null);
  assert.deepEqual(Object.keys(obs.all()), ['LTAG']);
  s.weather = null;
  assert.equal(obs.of('LTAG'), null);
  assert.deepEqual(obs.all(), {});
  assert.deepEqual(obs.airportOf('LTAG'), AIRPORTS[0]);
});

test('worked out again on a new weather, new airports or after a minute, not on every read', () => {
  const { s, obs } = kit();
  obs.of('LTAG'); obs.all();
  assert.equal(s.calls, 1);
  s.now = 59_999; obs.of('LTAG');
  assert.equal(s.calls, 1);
  s.now = 60_000; obs.of('LTAG');
  assert.equal(s.calls, 2);
  s.weather = { ...WEATHER }; obs.of('LTAG');
  assert.equal(s.calls, 3);
  s.airports = [...AIRPORTS]; obs.of('LTAG');
  assert.equal(s.calls, 4);
});
