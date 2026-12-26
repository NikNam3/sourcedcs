// runwayUse, a place fact of each runway end (V26-PLAN-4A, ADR 0189; 7110.65 3-5-1, 2-9-3 e/f): how the end is used
// (arrivals, departures, both or not at all) and the approach in use to it. The runway owner sets it; the world picks
// the end into the wind once a mission (fromWind). Rules across places: only on an OPEN runway, and never both ends of
// one pavement at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { INCIRLIK_RUNWAY_ENDS } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { PLACE_FACTS } = require('../src/flight/facts/index.js');
const { newPlace } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { runwayUseOf, endsInUse } = require('../src/flight/world-reads.js');
const runwayUse = require('../src/flight/facts/place/runway-use.js');

const CITE = '3-5-1; 2-9-3 e, f';
const [E05, E23] = INCIRLIK_RUNWAY_ENDS;

/** A world with LTAG's places: the runway at `status`, 23 used as `use23`. */
function worldWith({ status = 'OPEN', use23 = 'NONE' } = {}) {
  const w = emptyWorld();
  const rwy = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: [E05, E23] }, facts: ['runwayStatus'] });
  rwy.facts.runwayStatus.state = status;
  const e05 = newPlace({ id: E05, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
  const e23 = newPlace({ id: E23, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
  e23.facts.runwayUse.state = use23;
  w.places = { 'LTAG/05-23': rwy, [E05]: e05, [E23]: e23 };
  return w;
}

const on05 = (over = {}) => ({ world: worldWith(over), subjectId: E05 });

test('runwayUse: set and fromWind', (t) => factTable(t, runwayUse, [
  [CITE, ['NONE'], 'set', { use: 'BOTH' }, ['BOTH', { approach: null }], on05()],
  [CITE, ['NONE'], 'set', { use: 'ARRIVALS', approach: 'ILS' }, ['ARRIVALS', { approach: 'ILS' }], on05()],
  [CITE, ['BOTH', { approach: 'ILS' }], 'set', { use: 'DEPARTURES' }, ['DEPARTURES', { approach: null }], on05()],
  [CITE, ['BOTH'], 'set', { use: 'NONE' }, ['NONE', { approach: null }], on05()],
  // a departures-only end has no approach to it
  [CITE, ['NONE'], 'set', { use: 'DEPARTURES', approach: 'ILS' }, 'BAD_ARGS', on05()],
  [CITE, ['NONE'], 'set', { use: 'NONE', approach: 'TAC' }, 'BAD_ARGS', on05()],
  [CITE, ['NONE'], 'set', { use: 'BOTH', approach: 'XYZ' }, 'BAD_ARGS', on05()],
  [CITE, ['NONE'], 'set', { use: 'SOMETIMES' }, 'BAD_ARGS', on05()],
  [CITE, ['NONE'], 'set', {}, 'BAD_ARGS', on05()],
  // 3-3-2: a closed or suspended runway is not used
  [CITE, ['NONE'], 'set', { use: 'BOTH' }, 'RUNWAY_NOT_OPEN', on05({ status: 'CLOSED' })],
  [CITE, ['NONE'], 'set', { use: 'ARRIVALS' }, 'RUNWAY_NOT_OPEN', on05({ status: 'SUSPENDED_WORKS' })],
  // taking an end out of use is always possible
  [CITE, ['BOTH'], 'set', { use: 'NONE' }, ['NONE'], on05({ status: 'CLOSED' })],
  // one direction on a pavement at a time
  [CITE, ['NONE'], 'set', { use: 'BOTH' }, 'OPPOSITE_END_IN_USE', on05({ use23: 'DEPARTURES' })],
  [CITE, ['NONE'], 'set', { use: 'NONE' }, ['NONE'], on05({ use23: 'BOTH' })],
  [CITE, ['NONE'], 'fromWind', { use: 'BOTH' }, ['BOTH', { approach: null }], on05()],
  [CITE, ['NONE'], 'fromWind', { use: 'DEPARTURES' }, ['DEPARTURES', { approach: null }], on05()],
  [CITE, ['NONE'], 'fromWind', { use: 'BOTH' }, 'OPPOSITE_END_IN_USE', on05({ use23: 'BOTH' })],
  [CITE, ['NONE'], 'fromWind', { use: 'NONE' }, 'BAD_ARGS', on05()],
  [CITE, ['NONE'], 'fromWind', {}, 'BAD_ARGS', on05()],
]));

test('runwayUse: writers, initial, registered, on runway ends only', () => {
  assert.deepEqual(runwayUse.writers, { set: { by: 'runwayOwner' }, fromWind: { by: 'world' } });
  assert.deepEqual(runwayUse.initial(), { state: 'NONE', values: { approach: null } });
  assert.equal(PLACE_FACTS.runwayUse, runwayUse);
  assert.throws(() => newPlace({ id: 'LTAG', placeKind: 'field', facts: ['runwayUse'] }), /runwayUse.*field/);
});

test('the reads: one end, and every end of a field in use', () => {
  const w = worldWith({ use23: 'ARRIVALS' });
  w.places[E23].facts.runwayUse.values = { approach: 'ILS' };
  assert.deepEqual(runwayUseOf(w, E23), { use: 'ARRIVALS', approach: 'ILS' });
  assert.deepEqual(runwayUseOf(w, E05), { use: 'NONE', approach: null });
  assert.equal(runwayUseOf(w, 'LTAG/99'), null);
  assert.deepEqual(endsInUse(w, ['LTAG/05', 'LTAG/23']), [{ end: E23, use: 'ARRIVALS', approach: 'ILS' }]);
});
