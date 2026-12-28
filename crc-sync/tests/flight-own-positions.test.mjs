// One controller at several Positions of a field (effect row 59; JO 7210.3 2-6-5, H199): who moves the flight on the ground has it,
// with no handoff typed to oneself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, undoStep } from './helpers/flight-engine-world.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { enterLine } = require('../src/flight/line/index.js');

const versions = (world) => ({ relations: {}, facts: Object.fromEntries(Object.entries(world.flights.f1.facts).map(([k, f]) => [k, f.version])) });
const parked = (holder, over = {}) => engineWorld({ f1: { control: ['HELD', { holder }], surface: ['PARKED'], clearance: ['CLEARED', { asFiled: true }], ...over } });
const ctx = engineCtx();
function enter(world, hats, text) {
  const got = enterLine(deepFreeze(world), { hat: hats[0], sessionHats: hats, subjectId: 'f1', text, basedOn: versions(world), anyHat: true }, ctx);
  assert.equal(got.refusal, undefined, `${text}: ${JSON.stringify(got)}`);
  return got;
}
const holder = (got) => [got.world.flights.f1.facts.control.state, got.world.flights.f1.facts.control.values.holder];
const TOWER = ['CD', 'GC', 'LC'];

test('taxi by the ground controller who is clearance delivery too: it is ground control\'s, and the next Position is offered it', () => {
  const taxi = enter(parked('CD'), TOWER, 'T A B 05');
  assert.deepEqual(holder(taxi), ['HELD', 'GC']);
  assert.ok(Object.values(taxi.world.requests).every(r => r.state === 'GRANTED'), 'nobody is asked');
  assert.deepEqual(holder(enter(taxi.world, TOWER, 'LC')), ['HELD', 'LC']);
});

test('takeoff straight from clearance delivery\'s strip: over ground control to the tower, one entry to undo', () => {
  const w = parked('CD', { surface: ['TAXIING', { holdShort: ['LTAG/05'] }], clearance: ['RELEASED', { asFiled: true, release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] });
  const got = enter(w, TOWER, 'TO 05');
  assert.deepEqual(holder(got), ['HELD', 'LC']);
  assert.deepEqual(holder({ world: undoStep(got.world, got.item, 'LC', ctx).world }), ['HELD', 'CD']);
});

test('what stays: another controller\'s flight, and one whose own Positions have no way between them', () => {
  assert.deepEqual(holder(enter(parked('CD'), ['GC', 'LC'], 'T A B 05')), ['HELD', 'CD'], 'clearance delivery is somebody else');
  const w = parked('CD', { surface: ['TAXIING', { holdShort: ['LTAG/05'] }], clearance: ['RELEASED', { asFiled: true, release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] });
  assert.deepEqual(holder(enter(w, ['CD', 'LC'], 'TO 05')), ['HELD', 'CD'], 'ground control between them is somebody else, or nobody');
});
