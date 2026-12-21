// The automatic ATIS and the wind pick through the real flight store (V26-PLAN-4A, ADR 0187): the engine takes the world's
// runwayUse fromWind, the field's atis broadcast and offAir, and the tower's USE on the typed line; a mission reset starts
// the field OFF_AIR again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { storeKit, entry, ok } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { createRunwayFromWind } = require('../src/flight-runtime/runway-from-wind.js');
const { atisOf, runwayUseOf } = require('../src/flight/world-reads.js');

const world = (kind, args) => ({ source: 'world', subjectId: 'LTAG', fact: 'atis', kind, args });
const log = { warn() {} };

test('the wind pick once a mission, then the tower changes it; the field ATIS on and off the air', () => {
  const kit = storeKit();
  const store = kit.make();
  const wind = createRunwayFromWind({ store, directory: kit.directory, log, windOf: (f) => (f === 'LTAG' ? { fromDegTrue: 230, speedKt: 12 } : null) });
  wind.run();
  assert.deepEqual(runwayUseOf(store.world(), 'LTAG/23'), { use: 'BOTH', approach: null });
  ok(store, entry(store, 'LC', 'LTAG/23', 'runwayUse', 'set', { use: 'NONE' }));
  wind.run();
  assert.equal(runwayUseOf(store.world(), 'LTAG/23').use, 'NONE', 'not picked again this mission');
  ok(store, entry(store, 'LC', 'LTAG/05', 'runwayUse', 'set', { use: 'ARRIVALS', approach: 'ILS' }));

  assert.equal(store.apply(world('broadcast', { letter: 'A', key: 'k', observedAt: 0, text: 'T' })).ok, true);
  assert.equal(atisOf(store.world(), 'LTAG').state, 'ON_AIR');
  assert.equal(store.apply(world('offAir', { at: kit.t.wall })).ok, true);
  assert.deepEqual(atisOf(store.world(), 'LTAG'), { state: 'OFF_AIR', letter: 'A', key: 'k', observedAt: 0, text: 'T', offAirAt: kit.t.wall });
});

test('a controller cannot write the ATIS, nor the wind pick', () => {
  const kit = storeKit();
  const store = kit.make();
  const as = (kind, args, subjectId = 'LTAG', fact = 'atis') => store.apply({ ...entry(store, 'LC', subjectId, fact, kind, args) });
  assert.equal(as('broadcast', { letter: 'A', key: 'k', observedAt: 0, text: 'T' }).ok, false);
  assert.equal(as('fromWind', {}, 'LTAG/05', 'runwayUse').ok, false);
});
