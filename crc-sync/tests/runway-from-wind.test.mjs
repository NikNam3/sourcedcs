// The runway into the wind (V26-PLAN-4A, ADR 0189; 7110.65 3-5-1 a): the pure pick (flight/suggest/into-wind.js) and
// the world's fromWind once a mission (flight-runtime/runway-from-wind.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { endsIntoWind } = require('../src/flight/suggest/into-wind.js');
const { fromWindInputs } = require('../src/flight-runtime/runway-from-wind.js');
const { newPlace } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { loadFacilities } = require('../src/facility/load.js');
const { atisText } = require('../src/atis/text.js');

const ENDS = [{ end: 'LTAG/05', headingTrue: 52.7 }, { end: 'LTAG/23', headingTrue: 232.7 }];

test('5 kt or more: the end most nearly aligned with the wind', () => {
  assert.deepEqual(endsIntoWind({ ends: ENDS, windFromTrue: 40, speedKt: 10, calmWindEnd: null }), ['LTAG/05']);
  assert.deepEqual(endsIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 5, calmWindEnd: 'LTAG/05' }), ['LTAG/23']);
});

test('under 5 kt: the calm-wind end the facility names, else the end most into the wind', () => {
  assert.deepEqual(endsIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 4, calmWindEnd: 'LTAG/05' }), ['LTAG/05']);
  assert.deepEqual(endsIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 4, calmWindEnd: null }), ['LTAG/23']);
});

test('a tie is no pick, never a first match; no ends, no pick', () => {
  assert.deepEqual(endsIntoWind({ ends: ENDS, windFromTrue: 142.7, speedKt: 10, calmWindEnd: null }), []);
  assert.deepEqual(endsIntoWind({ ends: [], windFromTrue: 0, speedKt: 10, calmWindEnd: null }), []);
});

function world({ v05 = 0, v23 = 0 } = {}) {
  const w = emptyWorld();
  for (const [end, v] of [['LTAG/05', v05], ['LTAG/23', v23]]) {
    const p = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
    p.facts.runwayUse.version = v;
    w.places[end] = p;
  }
  return w;
}

const directory = {
  fieldIds: () => ['LTAG', 'LTAN'],
  endsOfField: (f) => (f === 'LTAG' ? ['LTAG/05', 'LTAG/23'] : []),
  endGeometry: (end) => ({ headingTrue: ENDS.find(e => e.end === end).headingTrue }),
  calmWindEnd: () => null,
  windUseOf: () => 'BOTH',
};

test('parallel runways are into the wind together (ADR 0212); across them, neither direction', () => {
  const parallels = [['01L', 16.7], ['19R', 196.7], ['01R', 16.7], ['19L', 196.7]].map(([end, headingTrue]) => ({ end, headingTrue }));
  const into = (windFromTrue) => endsIntoWind({ ends: parallels, windFromTrue, speedKt: 10, calmWindEnd: null });
  assert.deepEqual(into(30), ['01L', '01R']);
  assert.deepEqual(into(180), ['19R', '19L']);
  assert.deepEqual(into(106.7), []);
  assert.deepEqual(endsIntoWind({ ends: parallels, windFromTrue: 180, speedKt: 3, calmWindEnd: '01L' }), ['01L', '01R'], 'calm: the named end and its parallel');
});

test('a field none of whose ends was set this mission gets fromWind on the end into the wind', () => {
  const windOf = (field) => (field === 'LTAG' ? { fromDegTrue: 230, speedKt: 12 } : null);
  assert.deepEqual(fromWindInputs(world(), directory, windOf),
    [{ source: 'world', subjectId: 'LTAG/23', fact: 'runwayUse', kind: 'fromWind', args: { use: 'BOTH' } }]);
});

test('once any end of the field was set this mission, or with no wind, nothing', () => {
  const windOf = () => ({ fromDegTrue: 230, speedKt: 12 });
  assert.deepEqual(fromWindInputs(world({ v05: 1 }), directory, windOf), []);
  assert.deepEqual(fromWindInputs(world(), directory, () => null), []);
});

test('Konya lands on the runway with the ILS side and departs the other, in both directions and when calm (human, 2026-12-25)', () => {
  const { directory: d } = loadFacilities({ env: {} });
  const w = emptyWorld();
  for (const end of d.endsOfField('LTAN')) w.places[end] = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
  const picked = (fromDegTrue, speedKt) => Object.fromEntries(fromWindInputs(w, d, f => (f === 'LTAN' ? { fromDegTrue, speedKt } : null)).map(i => [i.subjectId, i.args.use]));
  assert.deepEqual(picked(20, 10), { 'LTAN/01L': 'ARRIVALS', 'LTAN/01R': 'DEPARTURES' });
  assert.deepEqual(picked(200, 10), { 'LTAN/19R': 'ARRIVALS', 'LTAN/19L': 'DEPARTURES' });
  assert.deepEqual(picked(200, 3), { 'LTAN/01L': 'ARRIVALS', 'LTAN/01R': 'DEPARTURES' });
  const observation = { wind: { calm: true }, visibility: { sm: 10, less: false }, presentWeather: [], sky: { clear: true }, temperatureC: 5, altimeterInHg: 29.92 };
  const ends = Object.entries(picked(20, 10)).map(([end, use]) => ({ end, use, approach: null }));
  assert.match(atisText({ name: 'Konya', letter: 'A', observedAt: 0, observation, ends }), /LANDING RUNWAY ZERO ONE LEFT\.\nDEPARTING RUNWAY ZERO ONE RIGHT\./);
});
