// The world's reads (mid review R2 M6; src/flight/world-reads.js): every caller passes the world it holds, so a read sees
// the draft of its item. The answers are the ones the real lookups gave before the move (STATE-MODEL-PLAN-S2 Task 8,
// questions.md Q26, Q35), over the fixture lookups (LTAG the one directory field) and a world the test builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { withRunwayEnds } from './helpers/flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { codeHeldBy, releaseSwitchOf, departureFieldOf, destinationFieldOf } = require('../src/flight/world-reads.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { newFlight } = require('../src/flight/record.js');

/** A world with flights `[id, spec]`, spec: { surface: [state, values], clearance: [state, values], beacon, life }. */
function worldWith(...flights) {
  const world = emptyWorld();
  for (const [id, s = {}] of flights) {
    const f = newFlight({ id, callsign: `C${id}`, rules: 'IFR', beacon: s.beacon ?? null,
      init: { surface: { airborne: false }, control: { holder: 'CD' } } });
    if (s.surface) f.facts.surface = { state: s.surface[0], values: { ...f.facts.surface.values, ...s.surface[1] }, version: 1 };
    if (s.clearance) f.facts.clearance = { state: s.clearance[0], values: { ...f.facts.clearance.values, ...s.clearance[1] }, version: 1 };
    if (s.life) f.life = s.life;
    world.flights[id] = f;
  }
  return world;
}

test('releaseSwitchOf reads the runway end\'s place fact; no such place is null (DES §6.2)', () => {
  const world = withRunwayEnds(emptyWorld(), { 'LTAG/23': 'REQUIRED' });
  assert.equal(releaseSwitchOf(world, 'LTAG/05'), 'AUTO');
  assert.equal(releaseSwitchOf(world, 'LTAG/23'), 'REQUIRED');
  assert.equal(releaseSwitchOf(world, 'LTAG/17'), null);
  assert.equal(releaseSwitchOf(world, undefined), null);
});

test('departureFieldOf: the surface\'s field (end, hold-short list, departedFrom), then the filed plan\'s directory field (Q26)', () => {
  const world = worldWith(
    ['g', { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }] }],
    ['t', { surface: ['TAXIING', { taxiRoute: ['A'], holdShort: ['LTAG/05'] }] }],
    ['a', { surface: ['AIRBORNE', { departedFrom: 'LTAG' }] }],
    ['p', { surface: ['PARKED', {}] }],
    ['q', { surface: ['PARKED', {}] }],
    ['n', { surface: ['PARKED', {}] }],
  );
  const filed = { p: { departure: 'LTAG', destination: 'LTAC' }, q: { departure: 'LFPG', destination: 'LTAG' } };
  const L = fixtureLookups({ filedPlan: (id) => filed[id] ?? null });
  assert.equal(departureFieldOf(world, 'g', L), 'LTAG');
  assert.equal(departureFieldOf(world, 't', L), 'LTAG', 'the hold-short list (R1 I2)');
  assert.equal(departureFieldOf(world, 'a', L), 'LTAG');
  assert.equal(departureFieldOf(world, 'p', L), 'LTAG', 'the filed departure aerodrome, a directory field');
  assert.equal(departureFieldOf(world, 'q', L), null, 'a filed aerodrome that is no directory field');
  assert.equal(departureFieldOf(world, 'n', L), null, 'no plan, no end');
  assert.equal(departureFieldOf(world, 'f9', L), null, 'unknown flight');
});

test('destinationFieldOf: the clearance limit, its destination, the filed destination, the first directory field', () => {
  const world = worldWith(['l', { clearance: ['CLEARED', { limit: 'LTAG', destination: 'LTAN' }] }],
    ['d', { clearance: ['CLEARED', { limit: 'TARSU', destination: 'LTAG' }] }], ['x', { clearance: ['CLEARED', { destination: 'LTAN' }] }],
    ['f'], ['n']);
  const L = fixtureLookups({ filedPlan: (id) => (id === 'f' ? { departure: null, destination: 'LTAG' } : null) });
  assert.equal(destinationFieldOf(world, 'l', L), 'LTAG', 'the limit is a field');
  assert.equal(destinationFieldOf(world, 'd', L), 'LTAG', 'a fix limit: the destination');
  assert.equal(destinationFieldOf(world, 'x', L), null, 'no directory field');
  assert.equal(destinationFieldOf(world, 'f', L), 'LTAG', 'the filed plan\'s');
  assert.equal(destinationFieldOf(world, 'n', L), null);
  assert.equal(destinationFieldOf(world, 'f9', L), null);
});

test('codeHeldBy: the ACTIVE flight whose bound code (clearance code, else beacon) it is, the lowest id; shared are nobody\'s (Q35)', () => {
  const world = worldWith(
    ['f1', { clearance: ['CLEARED', { asFiled: true, code: '4621' }] }],
    ['f2', { beacon: '5123' }],
    ['f3', { beacon: '6001', life: { state: 'ENDED', reason: 'DROPPED' } }],
    ['f4', { beacon: '1111', clearance: ['CLEARED', { asFiled: true, code: '2222' }] }],
    ['f5', { beacon: '1200' }],
    ['f6', { clearance: ['CLEARED', { asFiled: true, code: '4000' }] }],
    ['f7', { beacon: '4500' }],
    ['f8', { beacon: '4401' }],
    ['f10', { beacon: '3333' }],
    ['f9', { beacon: '3333' }],
  );
  const L = fixtureLookups();
  assert.equal(codeHeldBy(world, '4621', L), 'f1');
  assert.equal(codeHeldBy(world, '5123', L), 'f2');
  assert.equal(codeHeldBy(world, '6001', L), null, 'an ENDED flight holds no code');
  assert.equal(codeHeldBy(world, '2222', L), 'f4', 'the clearance\'s code binds');
  assert.equal(codeHeldBy(world, '1111', L), null, 'the beacon it replaced is free');
  assert.equal(codeHeldBy(world, '1200', L), null, 'shared (us-special-codes.js)');
  assert.equal(codeHeldBy(world, '4000', L), null, 'shared');
  assert.equal(codeHeldBy(world, '4500', L), null, 'non-discrete xx00');
  assert.equal(codeHeldBy(world, '4401', L), 'f8', 'a special code that is not shared is held like any');
  assert.equal(codeHeldBy(world, '3333', L), 'f9', 'two holders: the lowest id (f9 before f10; codes.js)');
  assert.equal(codeHeldBy(world, '7777', L), null);
  assert.equal(codeHeldBy(world, undefined, L), null);
});

test('a read sees the world it is given, not an older one (R2 M6)', () => {
  const before = withRunwayEnds(emptyWorld());
  const draft = structuredClone(before);
  draft.places['LTAG/05'].facts.releaseSwitch.state = 'REQUIRED';
  assert.equal(releaseSwitchOf(before, 'LTAG/05'), 'AUTO');
  assert.equal(releaseSwitchOf(draft, 'LTAG/05'), 'REQUIRED');
});
