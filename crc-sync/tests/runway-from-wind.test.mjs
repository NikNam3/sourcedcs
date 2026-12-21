// The runway into the wind (V26-PLAN-4A, ADR 0187; 7110.65 3-5-1 a): the pure pick (flight/suggest/into-wind.js) and
// the world's fromWind once a mission (flight-runtime/runway-from-wind.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { endIntoWind } = require('../src/flight/suggest/into-wind.js');
const { fromWindInputs } = require('../src/flight-runtime/runway-from-wind.js');
const { newPlace } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

const ENDS = [{ end: 'LTAG/05', headingTrue: 52.7 }, { end: 'LTAG/23', headingTrue: 232.7 }];

test('5 kt or more: the end most nearly aligned with the wind', () => {
  assert.equal(endIntoWind({ ends: ENDS, windFromTrue: 40, speedKt: 10, calmWindEnd: null }), 'LTAG/05');
  assert.equal(endIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 5, calmWindEnd: 'LTAG/05' }), 'LTAG/23');
});

test('under 5 kt: the calm-wind end the facility names, else the end most into the wind', () => {
  assert.equal(endIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 4, calmWindEnd: 'LTAG/05' }), 'LTAG/05');
  assert.equal(endIntoWind({ ends: ENDS, windFromTrue: 250, speedKt: 4, calmWindEnd: null }), 'LTAG/23');
});

test('a tie is no pick, never a first match; no ends, no pick', () => {
  assert.equal(endIntoWind({ ends: ENDS, windFromTrue: 142.7, speedKt: 10, calmWindEnd: null }), null);
  assert.equal(endIntoWind({ ends: [], windFromTrue: 0, speedKt: 10, calmWindEnd: null }), null);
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
};

test('a field none of whose ends was set this mission gets fromWind on the end into the wind', () => {
  const windOf = (field) => (field === 'LTAG' ? { fromDegTrue: 230, speedKt: 12 } : null);
  assert.deepEqual(fromWindInputs(world(), directory, windOf),
    [{ source: 'world', subjectId: 'LTAG/23', fact: 'runwayUse', kind: 'fromWind', args: {} }]);
});

test('once any end of the field was set this mission, or with no wind, nothing', () => {
  const windOf = () => ({ fromDegTrue: 230, speedKt: 12 });
  assert.deepEqual(fromWindInputs(world({ v05: 1 }), directory, windOf), []);
  assert.deepEqual(fromWindInputs(world(), directory, () => null), []);
});
