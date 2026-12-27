// The clearance fact and its release (STATE-MODEL-PLAN-S1 Task 5; docs/wip/DES-STATE-MODEL.md §5.2 clearance, H202;
// questions.md Q11, Q12 c, Q13). Every row quotes its paragraph; inputs are deep-frozen by factTable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { grammarTable, withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const clearance = require('../src/flight/facts/clearance.js');
const grammar = require('../src/flight/grammar/clearance.js');
const { hhmmToMs } = require('../src/flight/grammar/time.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { newFlight } = require('../src/flight/record.js');

const NONE = clearance.initial().values;
const v = (over) => ({ ...NONE, ...over });
const CLEARED = v({ asFiled: true });
const RELEASED = v({ asFiled: true, release: 'REL', voidAt: 1000 });
const STANDING05 = v({ asFiled: true, release: 'REL', standing: true, runwayEnd: 'LTAG/05' });
const EFFECT = { source: 'effect' };

// No departure field (the fixture's empty world) is treated as untowered (Q13). TOWERED: F1 parked, its filed plan
// departs LTAG, towered (world-reads.js departureFieldOf over ctx.world; R2 M6). UNTOWERED: the same, LTAG untowered.
/** A world of parked flights `[id, beacon]`. */
function parked(...flights) {
  const world = emptyWorld();
  for (const [id, beacon = null] of flights) world.flights[id] = newFlight({ id, callsign: `C${id}`, rules: 'IFR', beacon, init: { surface: { airborne: false } } });
  return world;
}
const FROM_LTAG = { filedPlan: () => ({ departure: 'LTAG', destination: null }) };
const TOWERED = { subjectId: 'F1', world: parked(['F1']), lookups: fixtureLookups(FROM_LTAG) };
// BY_HAND: no plan, so no departure field, cleared by a Position that works one towered field, or two.
const BY_HAND = { subjectId: 'F1', world: parked(['F1']), hat: 'CD', lookups: fixtureLookups({ filedPlan: () => null }) };
const BY_HAND_OF_TWO = { ...BY_HAND, lookups: fixtureLookups({ filedPlan: () => null, fieldsOf: () => ['LTAG', 'LTAN'] }) };
const UNTOWERED = { subjectId: 'F1', world: parked(['F1']), lookups: fixtureLookups({ ...FROM_LTAG, towered: () => false }) };
// AP_PICKUP: a plan from a satellite no facility file names, cleared by approach, whose one field is LTAG (ADR 0191 §4)
const AP_PICKUP = { subjectId: 'F1', world: parked(['F1']), hat: 'AP',
  lookups: fixtureLookups({ filedPlan: () => ({ departure: 'LTXS', destination: 'LTAG' }) }) };
/** A world holding F1 with a surface fact in `state`; a ctx at `now`. */
const onSurface = (state, now, track = null) => {
  const world = emptyWorld();
  world.flights.F1 = { kind: 'flight', id: 'F1', facts: { surface: { state, values: {}, version: 0 } } };
  return { subjectId: 'F1', now, world, lookups: fixtureLookups({ track: () => track }) };
};

test('clearance: initial NONE with every value empty', () => {
  assert.deepEqual(clearance.initial(), { state: 'NONE', values: {
    asFiled: false, route: null, limit: null, destination: null, depFreq: null, code: null, expectAlt: null,
    release: null, releaseAt: null, voidAt: null, expectedDelay: null, restrictions: null, runwayEnd: null,
    standing: false } });
});

test('clearance: clear (4-2-1, 4-3-2, 3-9-3 a 1) and the release at an untowered field (4-3-4)', (t) => {
  factTable(t, clearance, [
    ['4-2-1, 4-3-2', ['NONE', NONE], 'clear', { asFiled: true }, ['CLEARED', { asFiled: true, release: null }], TOWERED],
    ['4-2-1, 4-3-2, 3-9-3 a 1', ['NONE', NONE], 'clear',
      { route: ['TARSU', 'UA1', 'KEMER'], limit: 'LTAC', depFreq: '363.1', code: '4621', expectAlt: 240 },
      ['CLEARED', { asFiled: false, route: ['TARSU', 'UA1', 'KEMER'], limit: 'LTAC', depFreq: '363.1', code: '4621', expectAlt: 240 }],
      TOWERED],
    ['4-2-1 (an amended clearance replaces the old one)', ['CLEARED', v({ route: ['TARSU'], code: '4621' })], 'clear',
      { asFiled: true }, ['CLEARED', { asFiled: true, route: null, code: '4621' }], TOWERED], // it has no other code
    ['4-2-1 a, b (cleared to an airport via a route: it is the destination)', ['NONE', NONE], 'clear',
      { route: ['TARSU'], limit: 'LTAC', destination: 'LTAC' }, ['CLEARED', { route: ['TARSU'], limit: 'LTAC', destination: 'LTAC' }], TOWERED],
    ['TBL 2-3-11 A', ['NONE', NONE], 'clear', { asFiled: true, destination: 'TARSU' }, 'BAD_ARGS', TOWERED],
    ['4-2-1 (no route and not as filed is no clearance)', ['NONE', NONE], 'clear', { limit: 'LTAC' }, 'BAD_ARGS', TOWERED],
    ['4-2-1', ['NONE', NONE], 'clear', { asFiled: true, route: ['TARSU'] }, 'BAD_ARGS', TOWERED],
    ['4-2-1', ['NONE', NONE], 'clear', { route: ['NOWHERE'] }, 'UNKNOWN_FIX', TOWERED],
    ['TBL 2-3-11 F', ['NONE', NONE], 'clear', { asFiled: true, limit: 'NOWHERE' }, 'UNKNOWN_FIX', TOWERED],
    ['3-9-3 a 1 (a beacon code is four octal digits)', ['NONE', NONE], 'clear', { asFiled: true, code: '4681' }, 'BAD_ARGS', TOWERED],
    ['local; questions.md Q4 b', ['NONE', NONE], 'clear', { asFiled: true, squawk: '4621' }, 'BAD_ARGS', TOWERED],
    ['4-2-1', ['RELEASED', RELEASED], 'clear', { asFiled: true }, 'BAD_TRANSITION', TOWERED],
    ['4-3-4 f; H202 (a void time too: the release owner\'s release would overwrite it)', ['NONE', NONE], 'clear',
      { asFiled: true, voidAt: 9000 }, 'BAD_ARGS', TOWERED],
    ['4-3-4 c; H202', ['NONE', NONE], 'clear', { asFiled: true, releaseAt: 5000 }, 'BAD_ARGS', TOWERED],
    ['H202 (at a towered field the release is the release owner\'s)', ['NONE', NONE], 'clear',
      { asFiled: true, release: 'REL' }, 'BAD_ARGS', TOWERED],
    ['4-3-4 (untowered: the release is never silent)', ['NONE', NONE], 'clear', { asFiled: true }, 'RELEASE_NOT_STATED', UNTOWERED],
    ['4-3-4; questions.md Q13 (no departure field: treated as untowered)', ['NONE', NONE], 'clear', { asFiled: true },
      'RELEASE_NOT_STATED'],
    ['4-3-4; STATE-MODEL-PLAN-S3 T8 (no plan: the one field the clearing Position works)', ['NONE', NONE], 'clear', { route: ['TARSU'] },
      ['CLEARED', { route: ['TARSU'], release: null }], BY_HAND],
    ['4-3-4; ADR 0191 §4 (a filed departure no file names is not the clearing Position\'s field)', ['NONE', NONE], 'clear', { asFiled: true },
      'RELEASE_NOT_STATED', AP_PICKUP],
    ['4-3-4 (no plan and two fields: not known which)', ['NONE', NONE], 'clear', { route: ['TARSU'] }, 'RELEASE_NOT_STATED', BY_HAND_OF_TWO],
    ['4-3-4 (a void time alone is no release)', ['NONE', NONE], 'clear', { asFiled: true, voidAt: 9000 }, 'RELEASE_NOT_STATED',
      UNTOWERED],
    ['4-3-4 a; questions.md Q11', ['NONE', NONE], 'clear', { asFiled: true, release: 'REL', voidAt: 9000 },
      ['RELEASED', { release: 'REL', releaseAt: null, voidAt: 9000 }], UNTOWERED],
    ['4-3-4 c; questions.md Q11', ['NONE', NONE], 'clear', { asFiled: true, releaseAt: 5000, voidAt: 9000 },
      ['RELEASED', { release: 'REL', releaseAt: 5000, voidAt: 9000 }], UNTOWERED],
    ['4-3-4 b; questions.md Q11; ADR 0191 §4 (one entry with the expected delay)', ['NONE', NONE], 'clear',
      { asFiled: true, release: 'HFR', expectedDelay: 10 }, ['HOLD_FOR_RELEASE', { release: 'HFR', expectedDelay: 10 }], UNTOWERED],
    ['4-3-4 b 2 (hold for release includes departure delay information)', ['NONE', NONE], 'clear', { asFiled: true, release: 'HFR' },
      'BAD_ARGS', UNTOWERED],
    ['4-3-4 b 2 (an expected delay is with a hold only)', ['NONE', NONE], 'clear', { asFiled: true, release: 'REL', expectedDelay: 10 },
      'BAD_ARGS', UNTOWERED],
    ['4-3-4 b 2', ['NONE', NONE], 'clear', { asFiled: true, release: 'HFR', expectedDelay: -1 }, 'BAD_ARGS', UNTOWERED],
    ['4-3-4 b 1, f (a hold carries no void time: the later release does)', ['NONE', NONE], 'clear',
      { asFiled: true, release: 'HFR', expectedDelay: 10, voidAt: 9000 }, 'BAD_ARGS', UNTOWERED],
    ['H202 (at a towered field the hold is the release owner\'s)', ['NONE', NONE], 'clear',
      { asFiled: true, release: 'HFR', expectedDelay: 10 }, 'BAD_ARGS', TOWERED],
    ['4-3-4 b, c (held is not a release time)', ['NONE', NONE], 'clear', { asFiled: true, release: 'HFR', releaseAt: 5000 },
      'BAD_ARGS', UNTOWERED],
    ['4-3-4 f (the void time is after the release time)', ['NONE', NONE], 'clear',
      { asFiled: true, releaseAt: 9000, voidAt: 5000 }, 'BAD_ARGS', UNTOWERED],
    ['4-3-4', ['NONE', NONE], 'clear', { asFiled: true, release: 'GO' }, 'BAD_ARGS', UNTOWERED],
    // 4-3-4 binds "Departures from an airport without an operating control tower": an airborne pickup (4-2-8) is none
    // (final review 1 #1).
    ['4-2-8; 4-3-4 (airborne pickup: no release)', ['NONE', NONE], 'clear', { asFiled: true }, ['CLEARED', { release: null }],
      onSurface('AIRBORNE', 0)],
    ['4-2-8; 4-3-4 (the track says airborne)', ['NONE', NONE], 'clear', { asFiled: true }, ['CLEARED'],
      onSurface('PARKED', 0, { airborne: true })],
    ['4-3-4 (a release is for a departure)', ['NONE', NONE], 'clear', { asFiled: true, release: 'REL' }, 'BAD_ARGS',
      onSurface('AIRBORNE', 0)],
    ['4-3-4 c (a release time is for a departure)', ['NONE', NONE], 'clear', { asFiled: true, releaseAt: 5000 }, 'BAD_ARGS',
      onSurface('AIRBORNE', 0)],
    ['4-3-4 f (the void time has passed)', ['NONE', NONE], 'clear', { asFiled: true, release: 'REL', voidAt: 9000 }, 'BAD_ARGS',
      { ...UNTOWERED, now: 9000 }],
  ]);
});

test('clearance: limit, the release, the hold and the void time', (t) => {
  const HFR = v({ asFiled: true, runwayEnd: 'LTAG/05' });
  factTable(t, clearance, [
    ['TBL 2-3-11 A, F; DES §5.2 lateral (divert)', ['CLEARED', CLEARED], 'limit', { limit: 'LTAC', destination: 'LTAC' },
      ['CLEARED', { limit: 'LTAC', destination: 'LTAC' }]],
    ['TBL 2-3-11 F', ['RELEASED', RELEASED], 'limit', { limit: 'KEMER' }, ['RELEASED', { limit: 'KEMER', destination: null }]],
    ['TBL 2-3-11 F; questions.md Q11 (any state but NONE)', ['HOLD_FOR_RELEASE', HFR], 'limit', { limit: 'KEMER' },
      ['HOLD_FOR_RELEASE', { limit: 'KEMER' }]],
    ['TBL 2-3-11 F', ['CLEARED', CLEARED], 'limit', { limit: 'NOWHERE' }, 'UNKNOWN_FIX'],
    ['TBL 2-3-11 A', ['CLEARED', CLEARED], 'limit', { limit: 'LTAC', destination: 'somewhere' }, 'BAD_ARGS'],
    ['TBL 2-3-11 A, F', ['NONE', NONE], 'limit', { limit: 'KEMER' }, 'BAD_TRANSITION'],
    ['4-3-4 b, H202', ['CLEARED', CLEARED], 'holdForRelease', { runwayEnd: 'LTAG/05' },
      ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05', release: null }]],
    ['4-3-4 b, H202', ['CLEARED', CLEARED], 'holdForRelease', { runwayEnd: 'XXXX/01' }, 'BAD_ARGS'],
    ['4-3-4 b, H202', ['RELEASED', RELEASED], 'holdForRelease', { runwayEnd: 'LTAG/05' }, 'BAD_TRANSITION'],
    ['4-3-4 a', ['CLEARED', CLEARED], 'released', {}, ['RELEASED', { release: 'REL', releaseAt: null, voidAt: null }]],
    ['4-3-4 a, c, f', ['HOLD_FOR_RELEASE', v({ ...HFR, expectedDelay: 10 })], 'released',
      { at: 5000, voidAt: 9000, restrictions: 'FLY RWY HDG' },
      ['RELEASED', { releaseAt: 5000, voidAt: 9000, restrictions: 'FLY RWY HDG', expectedDelay: null, runwayEnd: null }]],
    ['4-3-4 f note; questions.md Q11 (a new release lifts VOID PASSED)', ['VOID_PASSED', RELEASED], 'released', { voidAt: 20000 },
      ['RELEASED', { voidAt: 20000 }]],
    ['4-3-4 f', ['CLEARED', CLEARED], 'released', { at: 9000, voidAt: 5000 }, 'BAD_ARGS'],
    ['4-3-4 f (a void time still to come)', ['CLEARED', CLEARED], 'released', { voidAt: 5000 }, 'BAD_ARGS', { now: 5000 }],
    ['4-3-4 f', ['CLEARED', CLEARED], 'released', { voidAt: 5001 }, ['RELEASED', { voidAt: 5001 }], { now: 5000 }],
    ['4-3-4 a', ['RELEASED', RELEASED], 'released', {}, 'BAD_TRANSITION'],
    ['4-3-4 a', ['NONE', NONE], 'released', {}, 'BAD_TRANSITION'],
    // R1 I1 (4-3-4 b, H202): the standing release is one end's switch, so it names the end; only it does
    ['4-3-4 a; H202; R1 I1', ['CLEARED', CLEARED], 'released', { standing: true, runwayEnd: 'LTAG/05' },
      ['RELEASED', { standing: true, runwayEnd: 'LTAG/05' }], EFFECT],
    ['H202; R1 I1 (a standing release names its end)', ['CLEARED', CLEARED], 'released', { standing: true }, 'BAD_ARGS', EFFECT],
    ['H202; R1 I1', ['CLEARED', CLEARED], 'released', { standing: true, runwayEnd: 'XXXX/01' }, 'BAD_ARGS', EFFECT],
    ['H202; R1 I1 (only the standing release names an end)', ['HOLD_FOR_RELEASE', HFR], 'released', { runwayEnd: 'LTAG/05' }, 'BAD_ARGS', EFFECT],
    ['4-3-4 a; H202; R1 I1 (the standing release moves to the AUTO end the flight now waits at)',
      ['RELEASED', STANDING05], 'released', { standing: true, runwayEnd: 'LTAG/23' }, ['RELEASED', { standing: true, runwayEnd: 'LTAG/23' }], EFFECT],
    ['4-3-4 a (an owner\'s release is not moved)', ['RELEASED', RELEASED], 'released', { standing: true, runwayEnd: 'LTAG/23' },
      'BAD_TRANSITION', EFFECT],
    ['4-3-4 b, H202; R1 I1 (taken back at a REQUIRED end)', ['RELEASED', STANDING05], 'holdForRelease', { runwayEnd: 'LTAG/23' },
      ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/23', standing: false, release: null }]],
    ['4-3-4 b 2', ['HOLD_FOR_RELEASE', HFR], 'holdRelease', { expectedDelay: 10 }, ['HOLD_FOR_RELEASE', { expectedDelay: 10 }]],
    ['4-3-4 b 2', ['HOLD_FOR_RELEASE', HFR], 'holdRelease', { expectedDelay: -1 }, 'BAD_ARGS'],
    ['4-3-4 b 2; H202 (the tower never holds a release on itself: no hold from CLEARED)', ['CLEARED', CLEARED], 'holdRelease',
      { expectedDelay: 10 }, 'BAD_TRANSITION'],
    ['4-3-4 f note', ['RELEASED', RELEASED], 'voidPassed', {}, ['VOID_PASSED', { voidAt: 1000 }], onSurface('HOLDING_SHORT', 1000)],
    ['4-3-4 f note; questions.md Q4 c (no surface, no track: nothing proves airborne)', ['RELEASED', RELEASED], 'voidPassed', {},
      ['VOID_PASSED'], { now: 2000 }],
    ['4-3-4 f note (not yet)', ['RELEASED', RELEASED], 'voidPassed', {}, 'BAD_TRANSITION', onSurface('HOLDING_SHORT', 999)],
    ['4-3-4 f note (no void time)', ['RELEASED', v({ release: 'REL' })], 'voidPassed', {}, 'BAD_TRANSITION', onSurface('PARKED', 5000)],
    ['4-3-4 f note (airborne: void times are for departing)', ['RELEASED', RELEASED], 'voidPassed', {}, 'BAD_TRANSITION',
      onSurface('AIRBORNE', 2000)],
    ['4-3-4 f note; questions.md Q11 (the track says airborne)', ['RELEASED', RELEASED], 'voidPassed', {}, 'BAD_TRANSITION',
      onSurface('CLEARED_FOR_TAKEOFF', 2000, { airborne: true })],
    ['4-3-4 f note', ['CLEARED', CLEARED], 'voidPassed', {}, 'BAD_TRANSITION', onSurface('PARKED', 2000)],
  ]);
});

test('clearance: a code another ACTIVE flight holds is CODE_IN_USE (ADR 0175 §7; questions.md Q35)', (t) => {
  // world-reads.js codeHeldBy answers the holder of a bound code over ctx.world: F2 binds 4621, F1 itself 5123.
  const CODES = { subjectId: 'F1', world: parked(['F1', '5123'], ['F2', '4621']), lookups: fixtureLookups(FROM_LTAG) };
  factTable(t, clearance, [
    ['3-9-3 a 1; ADR 0175 §7 (held by another flight)', ['NONE', NONE], 'clear', { asFiled: true, code: '4621' }, 'CODE_IN_USE', CODES],
    ['3-9-3 a 1; ADR 0175 §7 (its own code)', ['NONE', NONE], 'clear', { asFiled: true, code: '5123' },
      ['CLEARED', { code: '5123' }], CODES],
    ['3-9-3 a 1; ADR 0175 §7 (nobody holds it)', ['NONE', NONE], 'clear', { asFiled: true, code: '6123' },
      ['CLEARED', { code: '6123' }], CODES],
    ['4-2-1; ADR 0175 §7 (a re-clearance to a held code)', ['CLEARED', v({ asFiled: true, code: '5123' })], 'clear',
      { asFiled: true, code: '4621' }, 'CODE_IN_USE', CODES],
    ['3-9-3 a 1 (no code: nothing to check)', ['NONE', NONE], 'clear', { asFiled: true }, ['CLEARED', { code: null }], CODES],
  ]);
});

test('clearance: a code the aircraft selects itself is never assigned; 7700 is (JO 7110.65BB 5-2-3..5-2-6)', (t) => {
  const CODES = { subjectId: 'F1', world: parked(['F1', '5123']), lookups: fixtureLookups(FROM_LTAG) };
  factTable(t, clearance, [
    ['5-2-4 (7600: the aircraft squawks it)', ['NONE', NONE], 'clear', { asFiled: true, code: '7600' }, 'CODE_NOT_ASSIGNED', CODES],
    ['5-2-5 (7500: observed, never assigned)', ['NONE', NONE], 'clear', { asFiled: true, code: '7500' }, 'CODE_NOT_ASSIGNED', CODES],
    ['5-2-6 (7400: the UAS transmits it)', ['NONE', NONE], 'clear', { asFiled: true, code: '7400' }, 'CODE_NOT_ASSIGNED', CODES],
    ['US code list (7777: interceptor operations)', ['NONE', NONE], 'clear', { asFiled: true, code: '7777' }, 'CODE_NOT_ASSIGNED', CODES],
    ['US code list (0000: no discrete code)', ['NONE', NONE], 'clear', { asFiled: true, code: '0000' }, 'CODE_NOT_ASSIGNED', CODES],
    ['5-2-3 1 (7700: assigned to an emergency not radar identified)', ['NONE', NONE], 'clear', { asFiled: true, code: '7700' },
      ['CLEARED', { code: '7700' }], CODES],
  ]);
});

test('clearance: writers (DES §5.6, H202) and no kind for the tower to hold its own release', () => {
  assert.deepEqual(clearance.writers.clear, { by: 'clearanceIssuer' });
  assert.deepEqual(clearance.writers.limit, { by: 'controlHolder' });
  assert.deepEqual(clearance.writers.holdForRelease, { by: 'world' });
  assert.deepEqual(clearance.writers.released, [{ by: 'releaseOwner' }, { by: 'world' }]);
  assert.deepEqual(clearance.writers.holdRelease, { by: 'releaseOwner' });
  assert.deepEqual(clearance.writers.voidPassed, { by: 'world' });
  for (const [kind, rule] of Object.entries(clearance.writers)) {
    for (const r of [rule].flat()) assert.ok(r.by !== 'runwayOwner', `${kind}: the tower writes no release (H202)`);
  }
  assert.match(clearance.persist.check({ state: 'CLEARED', values: { ...NONE, release: 'GO' } }), /release/);
  assert.equal(clearance.persist.check({ state: 'RELEASED', values: RELEASED }), null);
  // DES §5.9 (final review 1 #6): the release each state carries.
  assert.match(clearance.persist.check({ state: 'RELEASED', values: CLEARED }), /RELEASED without REL/);
  assert.match(clearance.persist.check({ state: 'CLEARED', values: RELEASED }), /release in CLEARED/);
  assert.match(clearance.persist.check({ state: 'HOLD_FOR_RELEASE', values: CLEARED }), /HOLD_FOR_RELEASE/);
  assert.match(clearance.persist.check({ state: 'VOID_PASSED', values: v({ asFiled: true, release: 'REL' }) }), /VOID_PASSED/);
  assert.equal(clearance.persist.check({ state: 'HOLD_FOR_RELEASE', values: v({ asFiled: true, release: 'HFR' }) }), null);
  // R1 I1: RELEASED names a runway end exactly while its release is the standing one
  assert.equal(clearance.persist.check({ state: 'RELEASED', values: STANDING05 }), null);
  assert.match(clearance.persist.check({ state: 'RELEASED', values: { ...STANDING05, runwayEnd: null } }), /exactly while standing/);
  assert.match(clearance.persist.check({ state: 'RELEASED', values: { ...RELEASED, runwayEnd: 'LTAG/05' } }), /exactly while standing/);
});

test('clearance: the grammar (TBL 2-3-11; questions.md Q12 c)', (t) => {
  const now = hhmmToMs('1200', 20_000 * 86_400_000);
  const at = (hhmm) => hhmmToMs(hhmm, now);
  grammarTable(t, grammar, [
    ['TBL 2-3-11 (cleared as filed)', 'C', { kind: 'clear', args: { asFiled: true } }],
    ['TBL 2-3-11; 4-3-4 a', 'C REL VOID 1210', { kind: 'clear', args: { asFiled: true, release: 'REL', voidAt: at('1210') } }],
    ['TBL 2-3-11; 4-3-4 c', 'C REL @1205 VOID 1215',
      { kind: 'clear', args: { asFiled: true, release: 'REL', releaseAt: at('1205'), voidAt: at('1215') } }],
    ['4-3-4 c, f (the void time belongs to its release time)', 'C REL @2350 VOID 0010',
      { kind: 'clear', args: { asFiled: true, release: 'REL', releaseAt: at('2350'), voidAt: at('2350') + 20 * 60_000 } }],
    ['TBL 2-3-11; 4-3-4 b 2; ADR 0191 §4', 'C hfr 10m', { kind: 'clear', args: { asFiled: true, release: 'HFR', expectedDelay: 10 } }],
    ['4-3-4 b 2 (the delay is the fact\'s to require)', 'C HFR', { kind: 'clear', args: { asFiled: true, release: 'HFR' } }],
    ['4-3-4 a, b', 'C REL HFR', 'BAD_ARGS'],
    ['4-3-4 b 2 (a delay belongs to the hold)', 'C REL 10M', 'BAD_ARGS'],
    ['local', 'C HFR 10', 'BAD_ARGS'],
    ['local', 'C VIA TARSU UA1 KEMER', { kind: 'clear', args: { route: ['TARSU', 'UA1', 'KEMER'] } }],
    ['local; 4-3-4 a', 'C VIA TARSU REL VOID 1210', { kind: 'clear', args: { route: ['TARSU'], release: 'REL', voidAt: at('1210') } }],
    ['local', 'C VIA', 'BAD_ARGS'],
    ['local', 'C VIA REL', 'BAD_ARGS'],
    ['TBL 2-3-11 F', 'C TARSU', { kind: 'limit', args: { limit: 'TARSU' } }],
    ['TBL 2-3-11 F; 4-3-4 (to a limit as filed, released)', 'C TARSU REL', { kind: 'clear', args: { asFiled: true, limit: 'TARSU', release: 'REL' } }],
    ['4-2-1 a, b ("cleared to (limit) via (route)")', 'C LTAC VIA TARSU KEMER',
      { kind: 'clear', args: { route: ['TARSU', 'KEMER'], limit: 'LTAC', destination: 'LTAC' } }],
    ['4-2-1 a, b; 4-3-4 b', 'C KEMER VIA TARSU HFR 5M', { kind: 'clear', args: { route: ['TARSU'], limit: 'KEMER', release: 'HFR', expectedDelay: 5 } }],
    ['4-2-1 a (no clearance yet: the limit is the clearance, as filed)', 'C LTAC',
      { kind: 'clear', args: { asFiled: true, limit: 'LTAC', destination: 'LTAC' } }, withFlight({ clearance: { state: 'NONE' } })],
    ['TBL 2-3-11 A (a clearance stands: the limit is amended)', 'C LTAC',
      { kind: 'limit', args: { limit: 'LTAC', destination: 'LTAC' } }, withFlight({ clearance: { state: 'CLEARED' } })],
    ['local', 'C TARSU KEMER', 'BAD_ARGS'],
    ['local', 'C LTAC VIA', 'BAD_ARGS'],
    ['TBL 2-3-11 F (a four-letter fix the map knows is the fix)', 'C DANI', { kind: 'limit', args: { limit: 'DANI' } }, { lookups: fixtureLookups({ fixes: ['DANI'] }) }],
    ['TBL 2-3-11 A (an airport that is a point of the map too is the airport)', 'C LTAG', { kind: 'limit', args: { limit: 'LTAG', destination: 'LTAG' } }, { lookups: fixtureLookups({ fixes: ['LTAG'] }) }],
    ['TBL 2-3-11', 'C VOID 1210 REL', 'BAD_ARGS'],
    ['TBL 2-3-11; ADR 0079', 'C REL VOID 2460', 'BAD_ARGS'],
    ['TBL 2-3-11 A', 'C LTAC', { kind: 'limit', args: { limit: 'LTAC', destination: 'LTAC' } }],
    ['TBL 2-3-11 F', 'C KEMER', { kind: 'limit', args: { limit: 'KEMER' } }],
    ['TBL 2-3-11 F', 'C NOWHERE', 'UNKNOWN_FIX'],
    ['TBL 2-3-11 A', 'C LTAC LTAF', 'BAD_ARGS'],
    ['4-3-4 a; questions.md Q12 c', 'REL', { kind: 'released', args: {} }],
    ['4-3-4 a, f; questions.md Q12 c', 'REL VOID 1210', { kind: 'released', args: { voidAt: at('1210') } }],
    ['4-3-4 c, f; questions.md Q12 c', 'REL @1205 VOID 1215', { kind: 'released', args: { at: at('1205'), voidAt: at('1215') } }],
    ['4-3-4 c', 'REL @1205', { kind: 'released', args: { at: at('1205') } }],
    ['4-3-4 c, f (the void time belongs to its release time)', 'REL @2350 VOID 0010',
      { kind: 'released', args: { at: at('2350'), voidAt: at('2350') + 20 * 60_000 } }],
    ['4-3-4 c', 'REL @1260', 'BAD_ARGS'],
    ['4-3-4 a', 'REL HFR', 'BAD_ARGS'],
    ['local (void time; 4-3-4 f)', 'VOID 1210', { kind: 'released', args: { voidAt: at('1210') } }],
    ['local', 'VOID 1210 REL', 'BAD_ARGS'],
    ['local (release held, expect delay; 4-3-4 b 2)', 'HFR 10M', { kind: 'holdRelease', args: { expectedDelay: 10 } }],
    ['local', 'HFR', 'BAD_ARGS'],
    ['local', 'HFR TEN', 'BAD_ARGS'],
    ['local', 'HFR 10', 'BAD_ARGS'],
    ['4-3-4 c (a time, not a place)', 'REL @TARSU', 'BAD_ARGS'],
    ['4-3-4 f', 'VOID', 'BAD_ARGS'],
    ['local', 'HFR 10 MIN', 'BAD_ARGS'],
  ], { now });
  assert.equal(grammar.fact, 'clearance');
});

test('clearance is a registered flight fact', () => {
  assert.equal(FLIGHT_FACTS.clearance, clearance);
});
