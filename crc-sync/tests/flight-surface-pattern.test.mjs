// The surface and pattern facts (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.2 surface, pattern) and
// their grammars. Rulings: questions.md Q4 (re-entry, strict args), Q13 (the grammars put `field` in args when no runway
// token is typed), Q14 (a world event follows the world: airborne/holdShort/park from any ground state, landed from
// AIRBORNE), Q15 (airborne from CLEARED_TO_LAND, goAround from NONE, taxi from LUAW, R only on LA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { grammarTable, withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const surface = require('../src/flight/facts/surface.js');
const pattern = require('../src/flight/facts/pattern.js');
const surfaceGrammar = require('../src/flight/grammar/surface.js');
const patternGrammar = require('../src/flight/grammar/pattern.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');

const S = (over = {}) => ({ runwayEnd: null, intersection: null, taxiRoute: null, holdShort: [], landingType: null,
  continue: false, restrictedLowApproach: false, before: null, afterLanding: false, departedFrom: null, crossing: [], held: false, stand: null, ...over });
const E05 = 'LTAG/05';
const E23 = 'LTAG/23';
const WORLD = { source: 'world' };
const ctl = { by: 'controlHolder' };
const mao = { by: 'movementAreaOwner' };
const ro = { by: 'runwayOwner' };
const world = { by: 'world' };

/** A filed plan from `dep`, LTXS a directory field without an operating tower. */
const UNTOWERED_PLAN = (dep) => ({ filedPlan: () => ({ departure: dep, destination: null }),
  towered: (f) => ({ LTAG: true, LTXS: false }[f] ?? null) });

test('surface and pattern are registered, start where the spec says, and name their writers', () => {
  assert.equal(FLIGHT_FACTS.surface, surface);
  assert.equal(FLIGHT_FACTS.pattern, pattern);
  assert.deepEqual(surface.initialNeeds, ['airborne']);
  assert.deepEqual(surface.initial({ airborne: true }), { state: 'AIRBORNE', values: S() });
  assert.deepEqual(surface.initial({ airborne: false }), { state: 'PARKED', values: S() });
  assert.throws(() => surface.initial({ airborne: 'yes' }), /airborne/);
  assert.deepEqual(pattern.initial(), { state: 'NONE', values: { leg: null, seq: null, reports: [] } });
  assert.deepEqual({ ...surface.writers }, {
    taxi: mao, holdShort: [mao, ro, world], cross: [mao, ro], holdPosition: [mao, ro], continueTaxi: [mao, ro], luaw: ro, takeoff: ro, cancelTakeoff: ro, airborne: [ro, world, { by: 'clearanceIssuer', untowered: true }],
    land: [ro, { by: 'radarFinal' }], continue: ro, landed: [ro, world], park: [mao, world],
  });
  assert.deepEqual({ ...pattern.writers }, {
    inbound: ro, enter: ro, leg: ro, sequence: ro, goAround: [ro, world], closed: ro, depart: [ro, world], report: [ctl, ro],
    leave: [ro, world],
  });
  assert.ok(!Object.values(surface.writers).flat().some(w => w.by === ctl.by));
});

test('surface transitions', (t) => factTable(t, surface, [
  // taxi
  ['AIM 4-3-18, 3-7-2', ['PARKED', S()], 'taxi', { route: ['A', 'B'], holdShort: [E05], field: 'LTAG' },
    ['TAXIING', S({ taxiRoute: ['A', 'B'], holdShort: [E05] })]],
  ['AIM 4-3-18, 3-7-2 (after landing, to parking)', ['LANDED', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'taxi',
    { route: ['C'], holdShort: [] }, ['TAXIING', S({ taxiRoute: ['C'], afterLanding: true })]],
  // on the way in from a landing until it parks (STATE-MODEL-PLAN-S2 Task 2, Q42: parking then ends the record)
  ['AIM 4-3-18; Q42 (still on the way in)', ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['C'], holdShort: [E05], afterLanding: true })],
    'taxi', { route: ['D'], holdShort: [] }, ['TAXIING', S({ taxiRoute: ['D'], afterLanding: true })]],
  ['3-7-2 (a new taxi instruction while taxiing; Q4 a)', ['TAXIING', S({ taxiRoute: ['A'] })], 'taxi', { route: ['B'], holdShort: [] },
    ['TAXIING', { taxiRoute: ['B'] }]],
  ['3-7-2 (from holding short)', ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['A'], holdShort: [E05] })], 'taxi',
    { route: ['B'], holdShort: [] }, ['TAXIING', S({ taxiRoute: ['B'] })]],
  ['3-9-4 (taxi off the runway from LUAW; Q15)', ['LUAW', S({ runwayEnd: E05 })], 'taxi', { route: ['A'], holdShort: [] },
    ['TAXIING', S({ taxiRoute: ['A'] })]],
  ['AIM 4-3-18 (not while cleared for takeoff)', ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, before: 'LUAW' })], 'taxi',
    { route: ['A'], holdShort: [] }, 'BAD_TRANSITION'],
  ['AIM 4-3-18 (not airborne)', ['AIRBORNE', S()], 'taxi', { route: ['A'], holdShort: [] }, 'BAD_TRANSITION'],
  ['3-7-2 (a route of taxiways)', ['PARKED', S()], 'taxi', { route: [], holdShort: [] }, 'BAD_ARGS'],
  ['3-7-2 (hold short of a runway the lookups do not know)', ['PARKED', S()], 'taxi', { route: ['A'], holdShort: ['LTAG/14'] }, 'BAD_ARGS'],
  ['3-7-2 (holdShort is required; Q4 b)', ['PARKED', S()], 'taxi', { route: ['A'] }, 'BAD_ARGS'],
  // holdShort
  ['3-7-2', ['TAXIING', S({ taxiRoute: ['A'], holdShort: [E05] })], 'holdShort', { runwayEnd: E05 },
    ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['A'], holdShort: [E05] })]],
  ['3-7-2 (only while taxiing)', ['PARKED', S()], 'holdShort', { runwayEnd: E05 }, 'BAD_TRANSITION'],
  ['DES §5.2 surface (the world: from any ground state; Q14)', ['PARKED', S()], 'holdShort', { runwayEnd: E05 },
    ['HOLDING_SHORT', { runwayEnd: E05 }], WORLD],
  ['3-7-2 (a runway end the lookups do not know)', ['TAXIING', S({ taxiRoute: ['A'] })], 'holdShort', { runwayEnd: 'LTAG/14' }, 'BAD_ARGS'],
  ['3-7-2; Q42 (crossing on the way in)', ['TAXIING', S({ taxiRoute: ['C'], holdShort: [E05], afterLanding: true })], 'holdShort',
    { runwayEnd: E05 }, ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['C'], holdShort: [E05], afterLanding: true })]],
  ['DES §5.2 surface; Q42 (the world: vacated and holding short after landing)', ['LANDED', S({ runwayEnd: E23, landingType: 'FULL_STOP' })],
    'holdShort', { runwayEnd: E05 }, ['HOLDING_SHORT', S({ runwayEnd: E05, afterLanding: true })], WORLD],
  // luaw
  ['3-9-4', ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['A'] })], 'luaw', { runwayEnd: E05 },
    ['LUAW', S({ runwayEnd: E05 })]],
  ['3-9-4 (at an intersection, from taxiing)', ['TAXIING', S({ taxiRoute: ['A'] })], 'luaw', { runwayEnd: E23, intersection: 'B2' },
    ['LUAW', S({ runwayEnd: E23, intersection: 'B2' })]],
  ['3-9-4 (not from parked)', ['PARKED', S()], 'luaw', { runwayEnd: E05 }, 'BAD_TRANSITION'],
  ['3-9-4 (an intersection is a name)', ['HOLDING_SHORT', S({ runwayEnd: E05 })], 'luaw', { runwayEnd: E05, intersection: '' }, 'BAD_ARGS'],
  // takeoff
  ['3-9-10, 3-9-11 (from LUAW)', ['LUAW', S({ runwayEnd: E05, intersection: 'B2' })], 'takeoff', { runwayEnd: E05 },
    ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, intersection: 'B2', before: 'LUAW' })]],
  ['3-9-10 (from holding short)', ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['A'] })], 'takeoff', { runwayEnd: E05 },
    ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, before: 'HOLDING_SHORT' })]],
  ['3-9-4, 3-9-10 (from LUAW only on the end it is lined up on)', ['LUAW', S({ runwayEnd: E05 })], 'takeoff', { runwayEnd: E23 },
    { refusal: 'BAD_ARGS', detail: 'lined up on LTAG/05' }],
  ['3-9-10 (holding short of the pavement, the other end may be cleared)', ['HOLDING_SHORT', S({ runwayEnd: E05 })], 'takeoff',
    { runwayEnd: E23 }, ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E23, before: 'HOLDING_SHORT' })]],
  ['3-9-10, 3-9-11 (still taxiing to the runway; cancelled, it holds short)', ['TAXIING', S({ taxiRoute: ['A'], holdShort: [E05] })], 'takeoff',
    { runwayEnd: E05 }, ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, before: 'HOLDING_SHORT' })]],
  ['3-9-10 d (a runway on its taxi route is still to be crossed)', ['TAXIING', S({ taxiRoute: ['A'], holdShort: ['LTAN/09', E05] })], 'takeoff',
    { runwayEnd: E05 }, { refusal: 'BAD_TRANSITION', detail: 'to cross first: LTAN/09 (3-9-10 d)' }],
  ['3-9-10 (not from parked)', ['PARKED', S()], 'takeoff', { runwayEnd: E05 }, 'BAD_TRANSITION'],
  ['3-9-10; H212 (holding short at one field, cleared from another: no)', ['HOLDING_SHORT', S({ runwayEnd: 'LTAN/09' })], 'takeoff',
    { runwayEnd: E05 }, 'BAD_ARGS', { lookups: fixtureLookups({ fieldOf: (e) => ({ 'LTAG/05': 'LTAG', 'LTAN/09': 'LTAN' }[e] ?? null) }) }],
  // crossing a runway, holding position
  ['3-7-2 (short of it after all: the crossing is taken back, by either end)', ['TAXIING', S({ taxiRoute: ['C'], crossing: ['LTAG/23', 'LTAN/09'] })], 'holdShort', { runwayEnd: E05 },
    ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['C'], crossing: ['LTAN/09'] })]],
  ['3-7-2 c (short of it: on across)', ['HOLDING_SHORT', S({ runwayEnd: E05, taxiRoute: ['C'], holdShort: [E05] })], 'cross', { runwayEnd: E05 },
    ['TAXIING', S({ taxiRoute: ['C'], crossing: [E05] })]],
  ['3-7-2 c (before it gets there; after a landing it stays one that lands)', ['TAXIING', S({ taxiRoute: ['C'], holdShort: [E05], afterLanding: true })],
    'cross', { runwayEnd: E05 }, ['TAXIING', S({ taxiRoute: ['C'], crossing: [E05], afterLanding: true })]],
  ['3-7-2 c (not from a parking place)', ['PARKED', S()], 'cross', { runwayEnd: E05 }, 'BAD_TRANSITION'],
  ['local (to a parking place, kept by what follows on the way in)', ['LANDED', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'taxi', { route: ['C'], holdShort: [], stand: '71' },
    ['TAXIING', S({ taxiRoute: ['C'], afterLanding: true, stand: '71' })]],
  ['local', ['TAXIING', S({ taxiRoute: ['C'], afterLanding: true, stand: '71' })], 'taxi', { route: ['D'], holdShort: [] }, ['TAXIING', S({ taxiRoute: ['D'], afterLanding: true, stand: '71' })]],
  ['local', ['TAXIING', S({ taxiRoute: ['C'], holdShort: [E05], stand: '71' })], 'cross', { runwayEnd: E05 }, ['TAXIING', S({ taxiRoute: ['C'], crossing: [E05], stand: '71' })]],
  ['3-7-2 (hold position)', ['TAXIING', S({ taxiRoute: ['C'], holdShort: [E05] })], 'holdPosition', {}, ['TAXIING', S({ taxiRoute: ['C'], holdShort: [E05], held: true })]],
  ['3-7-2 (it does already)', ['TAXIING', S({ taxiRoute: ['C'], held: true })], 'holdPosition', {}, 'BAD_TRANSITION'],
  ['3-7-2 (continue taxiing)', ['TAXIING', S({ taxiRoute: ['C'], held: true })], 'continueTaxi', {}, ['TAXIING', S({ taxiRoute: ['C'] })]],
  ['3-7-2 (it was not held)', ['TAXIING', S({ taxiRoute: ['C'] })], 'continueTaxi', {}, 'BAD_TRANSITION'],
  // cancelTakeoff
  ['3-9-11 (back to LUAW)', ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, intersection: 'B2', before: 'LUAW' })], 'cancelTakeoff', {},
    ['LUAW', S({ runwayEnd: E05, intersection: 'B2' })]],
  ['3-9-11 (back to holding short)', ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, before: 'HOLDING_SHORT' })], 'cancelTakeoff', { field: 'LTAG' },
    ['HOLDING_SHORT', S({ runwayEnd: E05 })]],
  ['3-9-11 (no takeoff clearance to cancel)', ['LUAW', S({ runwayEnd: E05 })], 'cancelTakeoff', {}, 'BAD_TRANSITION'],
  // airborne (departedFrom: the field of the end it left, questions.md Q26)
  ['DES §5.2 surface; Q26', ['CLEARED_FOR_TAKEOFF', S({ runwayEnd: E05, before: 'LUAW' })], 'airborne', {}, ['AIRBORNE', S({ departedFrom: 'LTAG' })]],
  ['3-8-2 (touch-and-go: the arrival is a departure again); Q26', ['LANDED', S({ runwayEnd: E05, landingType: 'TOUCH_AND_GO' })], 'airborne', {},
    ['AIRBORNE', S({ departedFrom: 'LTAG' })]],
  ['3-8-2 (a full stop does not take off again)', ['LANDED', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'airborne', {}, 'BAD_TRANSITION'],
  ['P/CG GO AROUND (go-around off a landing clearance; Q15)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'airborne', {},
    ['AIRBORNE', S()]],
  ['P/CG GO AROUND; Q26 (it never touched down: departedFrom kept)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP',
    departedFrom: 'LTAG' })], 'airborne', {}, ['AIRBORNE', S({ departedFrom: 'LTAG' })]],
  ['DES §5.2 surface (a controller keeps the sequence at a towered field: not from taxiing; Q14)', ['TAXIING', S({ taxiRoute: ['A'] })], 'airborne',
    { field: 'LTAG' }, 'BAD_TRANSITION'],
  ['3-9-10 (at a towered field the takeoff clearance comes first)', ['PARKED', S()], 'airborne', {}, 'BAD_TRANSITION', { lookups: fixtureLookups(UNTOWERED_PLAN('LTAG')) }],
  // a field without an operating tower: the pilot's "airborne" call, entered by the clearance issuer (ADR 0191 §6; the human's Q3;
  // JO 7110.65 2-3 strip fields 14, 18: the actual departure time; 4-3-10)
  ['2-3 field 14; 4-3-10 (untowered, a directory field: departedFrom it)', ['PARKED', S()], 'airborne', {}, ['AIRBORNE', S({ departedFrom: 'LTXS' })],
    { lookups: fixtureLookups(UNTOWERED_PLAN('LTXS')) }],
  ['2-3 field 14; Q13 (no field known reads as untowered)', ['PARKED', S()], 'airborne', {}, ['AIRBORNE', S()]],
  ['2-3 field 14 (a filed departure no file names wins over the Position\'s field)', ['PARKED', S()], 'airborne', { field: 'LTAG' }, ['AIRBORNE', S()],
    { lookups: fixtureLookups(UNTOWERED_PLAN('LTQQ')) }],
  ['2-3 field 14 (from any ground state there)', ['TAXIING', S({ taxiRoute: ['A'] })], 'airborne', {}, ['AIRBORNE', S({ departedFrom: 'LTXS' })],
    { lookups: fixtureLookups(UNTOWERED_PLAN('LTXS')) }],
  ['DES §5.2 surface ("AIRBORNE E (track)": the world from any ground state; Q14)', ['TAXIING', S({ taxiRoute: ['A'] })], 'airborne', {},
    ['AIRBORNE', S()], WORLD],
  ['DES §5.2 surface (the world: a full stop that took off; Q14)', ['LANDED', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'airborne', {},
    ['AIRBORNE', S({ departedFrom: 'LTAG' })], WORLD],
  ['DES §5.2 surface; Q26 (the world, off a hold short)', ['HOLDING_SHORT', S({ runwayEnd: E23 })], 'airborne', {},
    ['AIRBORNE', S({ departedFrom: 'LTAG' })], WORLD],
  ['DES §5.2 surface (already airborne)', ['AIRBORNE', S()], 'airborne', {}, 'BAD_TRANSITION', WORLD],
  // land
  ['3-10-5, 3-8-1, TBL 2-3-11 L', ['AIRBORNE', S()], 'land', { runwayEnd: E05, landingType: 'FULL_STOP' },
    ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })]],
  ['3-10-5; Q26 (departedFrom kept)', ['AIRBORNE', S({ departedFrom: 'LTAG' })], 'land', { runwayEnd: E05, landingType: 'TOUCH_AND_GO' },
    ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'TOUCH_AND_GO', departedFrom: 'LTAG' })]],
  ['3-10-5 (after "continue": the clearance clears it)', ['AIRBORNE', S({ runwayEnd: E05, continue: true })], 'land', { runwayEnd: E05, landingType: 'OPTION' },
    ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'OPTION', continue: false })]],
  ['3-10-10 (altitude-restricted low approach)', ['AIRBORNE', S()], 'land', { runwayEnd: E23, landingType: 'LOW_APPROACH', restrictedLowApproach: true },
    ['CLEARED_TO_LAND', S({ runwayEnd: E23, landingType: 'LOW_APPROACH', restrictedLowApproach: true })]],
  ['3-10-5 (a new landing clearance; Q4 a)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'land',
    { runwayEnd: E05, landingType: 'TOUCH_AND_GO' }, ['CLEARED_TO_LAND', { landingType: 'TOUCH_AND_GO' }]],
  ['3-10-10 (R only on a low approach; Q15)', ['AIRBORNE', S()], 'land', { runwayEnd: E05, landingType: 'FULL_STOP', restrictedLowApproach: true }, 'BAD_ARGS'],
  ['3-10-5 (a landing type it does not know)', ['AIRBORNE', S()], 'land', { runwayEnd: E05, landingType: 'CRASH' }, 'BAD_ARGS'],
  ['3-10-5 (not on the ground)', ['TAXIING', S({ taxiRoute: ['A'] })], 'land', { runwayEnd: E05, landingType: 'FULL_STOP' }, 'BAD_TRANSITION'],
  // continue
  ['3-10-5, 3-9-4 (no safety logic: landing clearance withheld)', ['AIRBORNE', S()], 'continue', { runwayEnd: E05 },
    ['AIRBORNE', S({ runwayEnd: E05, continue: true })]],
  ['3-10-5; Q26 (departedFrom kept)', ['AIRBORNE', S({ departedFrom: 'LTAG' })], 'continue', { runwayEnd: E05 },
    ['AIRBORNE', S({ runwayEnd: E05, continue: true, departedFrom: 'LTAG' })]],
  ['3-10-5 (not once cleared to land)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'continue', { runwayEnd: E05 }, 'BAD_TRANSITION'],
  // landed
  ['3-10-5, 3-8-2; Q26 (landed clears departedFrom)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'TOUCH_AND_GO',
    departedFrom: 'LTAG' })], 'landed', {}, ['LANDED', S({ runwayEnd: E05, landingType: 'TOUCH_AND_GO' })]],
  ['3-10-5 (a controller keeps the sequence: not without a landing clearance; Q14)', ['AIRBORNE', S()], 'landed', {}, 'BAD_TRANSITION'],
  ['DES §5.2 surface ("LANDED E/C": the world lands without a clearance; Q14)', ['AIRBORNE', S({ runwayEnd: E05, continue: true })], 'landed', {},
    ['LANDED', S({ runwayEnd: E05 })], WORLD],
  ['3-10-5, 5-1-9 b; Q36 (the world names the end and the full stop: an arrival with no landing clearance)', ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    'landed', { runwayEnd: E23, landingType: 'FULL_STOP' }, ['LANDED', S({ runwayEnd: E23, landingType: 'FULL_STOP' })], WORLD],
  ['3-10-5, 5-1-9 b; Q36 (the world replaces the cleared end and type: it stopped on 23)', ['CLEARED_TO_LAND', S({ runwayEnd: E05,
    landingType: 'LOW_APPROACH', restrictedLowApproach: true })], 'landed', { runwayEnd: E23, landingType: 'FULL_STOP' },
    ['LANDED', S({ runwayEnd: E23, landingType: 'FULL_STOP' })], WORLD],
  ['3-10-5; Q36 (the world: a landing type it does not know)', ['AIRBORNE', S()], 'landed', { runwayEnd: E05, landingType: 'CRASH' }, 'BAD_ARGS', WORLD],
  ['3-10-5; Q36 (the world: an end it does not know)', ['AIRBORNE', S()], 'landed', { runwayEnd: 'LTAG/99', landingType: 'FULL_STOP' }, 'BAD_ARGS', WORLD],
  ['3-10-5; Q36 (a controller names neither: the landing clearance did)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })],
    'landed', { runwayEnd: E05 }, 'BAD_ARGS'],
  ['3-10-5; Q36 (a controller: no landing type)', ['CLEARED_TO_LAND', S({ runwayEnd: E05, landingType: 'FULL_STOP' })],
    'landed', { landingType: 'FULL_STOP' }, 'BAD_ARGS'],
  // park
  ['DES §5.1 life', ['TAXIING', S({ taxiRoute: ['C'] })], 'park', { field: 'LTAG' }, ['PARKED', S()]],
  ['DES §5.1 life (from LANDED)', ['LANDED', S({ runwayEnd: E05, landingType: 'FULL_STOP' })], 'park', {}, ['PARKED', S()]],
  ['DES §5.1 life (a controller: not from holding short)', ['HOLDING_SHORT', S({ runwayEnd: E05 })], 'park', {}, 'BAD_TRANSITION'],
  ['DES §5.1 life (the world parks from any ground state; Q14)', ['HOLDING_SHORT', S({ runwayEnd: E05 })], 'park', {}, ['PARKED', S()], WORLD],
  ['DES §5.1 life (already parked)', ['PARKED', S()], 'park', {}, 'BAD_TRANSITION', WORLD],
  ['DES §5.1 life (park takes only the field; Q4 b)', ['TAXIING', S({ taxiRoute: ['C'] })], 'park', { stand: '12' }, 'BAD_ARGS'],
]));

const P = (over = {}) => ({ leg: null, seq: null, reports: [], ...over });

test('pattern transitions', (t) => factTable(t, pattern, [
  ['DES §5.2 pattern', ['NONE', P()], 'inbound', {}, ['INBOUND', P()]],
  ['DES §5.2 pattern (already inbound)', ['INBOUND', P()], 'inbound', {}, 'BAD_TRANSITION'],
  ['AIM 4-3-3', ['INBOUND', P({ seq: 2 })], 'enter', { leg: 'DOWNWIND', field: 'LTAG' }, ['IN_PATTERN', P({ leg: 'DOWNWIND', seq: 2 })]],
  ['AIM 4-3-3 (from closed traffic)', ['CLOSED_TRAFFIC', P()], 'enter', { leg: 'CROSSWIND' }, ['IN_PATTERN', { leg: 'CROSSWIND' }]],
  ['AIM 4-3-3, Ruling M8 (an arrival outside any pattern is told to enter it)', ['NONE', P()], 'enter', { leg: 'DOWNWIND' },
    ['IN_PATTERN', P({ leg: 'DOWNWIND' })]],
  ['3-8-1 (GO AROUND, additional instructions: enter the downwind)', ['GO_AROUND', P()], 'enter', { leg: 'DOWNWIND' },
    ['IN_PATTERN', { leg: 'DOWNWIND' }]],
  ['AIM 4-3-3 (a departure told to re-enter)', ['DEPARTING', P()], 'enter', { leg: 'CROSSWIND' }, ['IN_PATTERN', { leg: 'CROSSWIND' }]],
  ['AIM 4-3-3 (already in the pattern: a leg, not an entry)', ['IN_PATTERN', P({ leg: 'BASE' })], 'enter', { leg: 'DOWNWIND' }, 'BAD_TRANSITION'],
  ['AIM 4-3-3 (a leg it does not know)', ['INBOUND', P()], 'enter', { leg: 'SIDEWAYS' }, 'BAD_ARGS'],
  ['AIM 4-3-3 (the next leg)', ['IN_PATTERN', P({ leg: 'DOWNWIND' })], 'leg', { leg: 'BASE' }, ['IN_PATTERN', { leg: 'BASE' }]],
  ['AIM 4-3-3 (overhead: initial, break)', ['IN_PATTERN', P({ leg: 'INITIAL' })], 'leg', { leg: 'BREAK' }, ['IN_PATTERN', { leg: 'BREAK' }]],
  ['AIM 4-3-3 (legs only in the pattern)', ['INBOUND', P()], 'leg', { leg: 'BASE' }, 'BAD_TRANSITION'],
  ['3-8-1', ['INBOUND', P()], 'sequence', { seq: 2 }, ['INBOUND', { seq: 2 }]],
  ['3-8-1 (re-sequenced in the pattern)', ['IN_PATTERN', P({ leg: 'DOWNWIND', seq: 2 })], 'sequence', { seq: 1 }, ['IN_PATTERN', { leg: 'DOWNWIND', seq: 1 }]],
  ['3-8-1 (an instrument arrival, in no pattern)', ['NONE', P({ reports: ['ESTABLISHED'] })], 'sequence', { seq: 1 }, ['INBOUND', P({ seq: 1, reports: ['ESTABLISHED'] })]],
  ['3-8-1 (number 0)', ['INBOUND', P()], 'sequence', { seq: 0 }, 'BAD_ARGS'],
  ['P/CG GO AROUND, 3-8-1', ['IN_PATTERN', P({ leg: 'FINAL', seq: 1, reports: ['R BASE'] })], 'goAround', {},
    ['GO_AROUND', P({ reports: ['R BASE'] })]],
  ['P/CG GO AROUND (an IFR arrival outside any pattern goes around; Q15)', ['NONE', P()], 'goAround', {}, ['GO_AROUND', P()]],
  ['P/CG GO AROUND (already going around)', ['GO_AROUND', P()], 'goAround', {}, 'BAD_TRANSITION'],
  ['AIM 4-3-3', ['GO_AROUND', P()], 'closed', {}, ['CLOSED_TRAFFIC', P()]],
  ['AIM 4-3-3 (from the pattern)', ['IN_PATTERN', P({ leg: 'FINAL', seq: 1 })], 'closed', {}, ['CLOSED_TRAFFIC', P()]],
  ['AIM 4-3-3 (from a departure)', ['DEPARTING', P()], 'closed', {}, ['CLOSED_TRAFFIC', P()]],
  ['AIM 4-3-3 (not inbound)', ['INBOUND', P()], 'closed', {}, 'BAD_TRANSITION'],
  ['3-8-2', ['IN_PATTERN', P({ leg: 'FINAL', seq: 1 })], 'depart', {}, ['DEPARTING', P()]],
  ['3-8-2 (a departure from NONE)', ['NONE', P()], 'depart', {}, ['DEPARTING', P()]],
  ['3-8-2 (already departing)', ['DEPARTING', P()], 'depart', {}, 'BAD_TRANSITION'],
  ['TBL 2-3-12 RP, RX', ['INBOUND', P()], 'report', { report: 'R INITIAL' }, ['INBOUND', { reports: ['R INITIAL'] }]],
  ['TBL 2-3-12 RP, RX (a second report)', ['IN_PATTERN', P({ leg: 'DOWNWIND', reports: ['R INITIAL'] })], 'report', { report: 'R TARSU' },
    ['IN_PATTERN', { reports: ['R INITIAL', 'R TARSU'] }]],
  ['TBL 2-3-12 RP (the same report again)', ['INBOUND', P({ reports: ['R INITIAL'] })], 'report', { report: 'R INITIAL' },
    ['INBOUND', { reports: ['R INITIAL'] }]],
  ['TBL 2-3-12 RP (an instrument arrival has no pattern)', ['NONE', P()], 'report', { report: 'R ESTABLISHED' }, ['NONE', { reports: ['R ESTABLISHED'] }]],
  ['TBL 2-3-12 RP (a report is text)', ['INBOUND', P()], 'report', { report: '' }, 'BAD_ARGS'],
  ['DES §5.2 pattern', ['IN_PATTERN', P({ leg: 'DOWNWIND', seq: 3, reports: ['R BASE'] })], 'leave', {}, ['NONE', P()]],
  ['DES §5.2 pattern (nothing to leave)', ['NONE', P()], 'leave', {}, 'BAD_TRANSITION'],
]));

const parked = withFlight({ surface: { state: 'PARKED', values: S() }, pattern: { state: 'NONE', values: P() } });
const landedAt = (end) => withFlight({ surface: { state: 'LANDED', values: S({ runwayEnd: end, landingType: 'FULL_STOP' }) } });
const twoFields = { lookups: fixtureLookups({ fieldsOf: () => ['LTAG', 'LTAN'] }) };

test('surface grammar', (t) => grammarTable(t, surfaceGrammar, [
  ['local', 'T A B 05', { kind: 'taxi', args: { route: ['A', 'B'], holdShort: [E05], field: 'LTAG' } }],
  ['local', 'T A', { kind: 'taxi', args: { route: ['A'], holdShort: [], field: 'LTAG' } }],
  ['local', 'T A B 05 23', { kind: 'taxi', args: { route: ['A', 'B'], holdShort: [E05, E23], field: 'LTAG' } }],
  ['local', 'T A B PRK 71', { kind: 'taxi', args: { route: ['A', 'B'], holdShort: [], field: 'LTAG', stand: '71' } }],
  ['local (behind PRK it is a stand, no runway)', 'T A B 23 PRK 05', { kind: 'taxi', args: { route: ['A', 'B'], holdShort: [E23], field: 'LTAG', stand: '05' } }],
  ['local', 'T', 'BAD_ARGS'],
  ['local', 'T 05', 'BAD_ARGS'],
  ['local (every runway is held short of, wherever it stands)', 'T A 05 B', { kind: 'taxi', args: { route: ['A', 'B'], holdShort: [E05], field: 'LTAG' } }],
  ['local', 'T A LTAG/05', { kind: 'taxi', args: { route: ['A'], holdShort: [E05], field: 'LTAG' } }],
  ['local; H290 (an altitude, a turn, a speed, a Position is no taxiway)', 'T A B 05 240', { refusal: 'BAD_ARGS', detail: 'unexpected 240' }],
  ['local; H290', 'T A L090', { refusal: 'BAD_ARGS', detail: 'unexpected L090' }],
  ['local; H290', 'T A S210', { refusal: 'BAD_ARGS', detail: 'unexpected S210' }],
  ['local; H290', 'T A B 05 AP', { refusal: 'BAD_ARGS', detail: 'unexpected AP' }],
  ['local', 'T C', { kind: 'taxi', args: { route: ['C'], holdShort: [], field: 'LTAG' } }, { ...landedAt(E05), ...twoFields }],
  ['local', 'T A', { refusal: 'CHOOSE', candidates: ['@LTAG', '@LTAN'] }, twoFields],
  ['local; H221 (M10: no field, no authority refusal in the grammar)', 'T A', { kind: 'taxi', args: { route: ['A'], holdShort: [] } }, { hat: null }],
  ['local; ADR 0172 §6 (no field to make the token whole)', 'HS 05', 'BAD_ARGS', { hat: null }],
  ['local', 'HS LTAG/05', { kind: 'holdShort', args: { runwayEnd: E05 } }, { hat: null }],
  ['3-7-2', 'HS 05', { kind: 'holdShort', args: { runwayEnd: E05 } }],
  ['3-7-2', 'HS', 'BAD_ARGS'],
  ['3-7-2', 'HS 05 23', 'BAD_ARGS'],
  ['3-9-4', 'W 23', { kind: 'luaw', args: { runwayEnd: E23 } }],
  ['3-9-4', 'W 05 @B2', { kind: 'luaw', args: { runwayEnd: E05, intersection: 'B2' } }],
  ['3-9-4', 'W 05 @', 'BAD_ARGS'],
  ['3-9-4', 'W 05 B2', 'BAD_ARGS'],
  ['local', 'TO 05', { kind: 'takeoff', args: { runwayEnd: E05 } }],
  ['local', 'TO LTAG/23', { kind: 'takeoff', args: { runwayEnd: E23 } }],
  ['local', 'X TO', { kind: 'cancelTakeoff', args: { field: 'LTAG' } }],
  ['local', 'AB', { kind: 'airborne', args: { field: 'LTAG' } }],
  ['local', 'AB X', 'BAD_ARGS'],
  ['TBL 2-3-11 L', 'LD 05', { kind: 'land', args: { runwayEnd: E05, landingType: 'FULL_STOP' } }],
  ['local', 'TG 23', { kind: 'land', args: { runwayEnd: E23, landingType: 'TOUCH_AND_GO' } }],
  ['local', 'SG 05', { kind: 'land', args: { runwayEnd: E05, landingType: 'STOP_AND_GO' } }],
  ['local; 3-10-10 (R)', 'LA 05 RSTR', { kind: 'land', args: { runwayEnd: E05, landingType: 'LOW_APPROACH', restrictedLowApproach: true } }],
  ['local', 'OPT 05', { kind: 'land', args: { runwayEnd: E05, landingType: 'OPTION' } }],
  ['TBL 2-3-11 L', 'LD 05 RSTR', { kind: 'land', args: { runwayEnd: E05, landingType: 'FULL_STOP', restrictedLowApproach: true } }],
  ['TBL 2-3-11 L', 'LD 05 X', 'BAD_ARGS'],
  ['TBL 2-3-11 L', 'LD', 'BAD_ARGS'],
  ['TBL 2-3-11 L', 'LD 05', { refusal: 'CHOOSE', candidates: ['LTAG/05', 'LTAN/05'] }, twoFields],
  ['local', 'CONT 05', { kind: 'continue', args: { runwayEnd: E05 } }],
  ['local', 'LND', { kind: 'landed', args: { field: 'LTAG' } }],
  ['local', 'PRK', { kind: 'park', args: { field: 'LTAG' } }, parked],
  ['local', 'PRK', { kind: 'park', args: { field: 'LTAG' } }, { ...landedAt(E05), hat: null }],
], { hat: 'LC' }));

test('pattern grammar', (t) => grammarTable(t, patternGrammar, [
  ['local', 'DOWNWIND', { kind: 'enter', args: { leg: 'DOWNWIND', field: 'LTAG' } }, withFlight({ pattern: { state: 'INBOUND', values: P() } })],
  ['local', 'BASE', { kind: 'leg', args: { leg: 'BASE', field: 'LTAG' } },
    withFlight({ pattern: { state: 'IN_PATTERN', values: P({ leg: 'DOWNWIND' }) } })],
  ['local', 'DOWNWIND', { kind: 'enter', args: { leg: 'DOWNWIND', field: 'LTAG' } }],
  ['local (the field is where)', 'DOWNWIND @LTAG', { kind: 'enter', args: { leg: 'DOWNWIND', field: 'LTAG' } }],
  ['local', 'BASE FINAL', 'BAD_ARGS'],
  ['3-8-1', '#2', { kind: 'sequence', args: { seq: 2, field: 'LTAG' } }],
  ['3-8-1', '#2 X', 'BAD_ARGS'],
  ['P/CG GO AROUND, 3-8-1', 'GA', { kind: 'goAround', args: { field: 'LTAG' } }],
  ['local', 'CL', { kind: 'closed', args: { field: 'LTAG' } }],
  ['TBL 2-3-12 RP, RX', 'R INITIAL', { kind: 'report', args: { report: 'R INITIAL', field: 'LTAG' } }],
  ['TBL 2-3-12 RP, RX', 'R TARSU', { kind: 'report', args: { report: 'R TARSU', field: 'LTAG' } }],
  ['TBL 2-3-12 RP, RX', 'R HIGH KEY', { kind: 'report', args: { report: 'R HIGH KEY', field: 'LTAG' } }],
  ['TBL 2-3-12 RP, RX', 'R', 'BAD_ARGS'],
  ['TBL 2-3-12 RP (a report belongs to no field)', 'R ESTABLISHED', { kind: 'report', args: { report: 'R ESTABLISHED' } }, twoFields],
  ['P/CG GO AROUND, 3-8-1', 'GA', { refusal: 'CHOOSE', candidates: ['@LTAG', '@LTAN'] }, twoFields],
  ['P/CG GO AROUND, 3-8-1; H221 (M10)', 'GA', { kind: 'goAround', args: {} }, { hat: 'XYZ' }],
  ['3-8-1 (a sequence of ten and more)', '#12', { kind: 'sequence', args: { seq: 12, field: 'LTAG' } }],
], { hat: 'LC' }));

test('departedFrom is stored only airborne or cleared to land, as a field name (Q26; DES §5.9)', () => {
  const check = surface.persist.check;
  assert.equal(check({ state: 'AIRBORNE', values: S({ departedFrom: 'LTAG' }) }), null);
  assert.equal(check({ state: 'CLEARED_TO_LAND', values: S({ runwayEnd: E05, landingType: 'FULL_STOP', departedFrom: 'LTAG' }) }), null);
  assert.equal(check({ state: 'AIRBORNE', values: S() }), null);
  assert.match(check({ state: 'LANDED', values: S({ runwayEnd: E05, landingType: 'FULL_STOP', departedFrom: 'LTAG' }) }), /departedFrom/);
  assert.match(check({ state: 'TAXIING', values: S({ departedFrom: 'LTAG' }) }), /departedFrom/);
  assert.match(check({ state: 'AIRBORNE', values: S({ departedFrom: '' }) }), /departedFrom/);
  const { departedFrom, ...old } = S();
  assert.ok(check({ state: 'AIRBORNE', values: old }), 'a value missing is refused (strict read)');
});

test('a surface stored before there was a parking place in it is read on (DES §5.9)', () => {
  const { stand, ...old } = S({ taxiRoute: ['C'], held: true });
  assert.deepEqual(surface.persist.migrate[2]({ state: 'TAXIING', values: old }), { state: 'TAXIING', values: S({ taxiRoute: ['C'], held: true }) });
  assert.match(surface.persist.check({ state: 'LANDED', values: S({ runwayEnd: E05, landingType: 'FULL_STOP', stand: '71' }) }), /stand/);
});

test('the departure field\'s surface half (Q26): on the ground the end\'s or hold-short list\'s field, then departedFrom', () => {
  const { surfaceDepartureField } = require('../src/flight/facts/surface-field.js');
  const l = fixtureLookups();
  assert.equal(surfaceDepartureField({ state: 'HOLDING_SHORT', values: S({ runwayEnd: E23 }) }, l), 'LTAG');
  assert.equal(surfaceDepartureField({ state: 'PARKED', values: S() }, l), null);
  assert.equal(surfaceDepartureField({ state: 'AIRBORNE', values: S({ departedFrom: 'LTAG' }) }, l), 'LTAG');
  assert.equal(surfaceDepartureField({ state: 'AIRBORNE', values: S({ runwayEnd: E05, continue: true }) }, l), null);
  assert.equal(surfaceDepartureField(null, l), null);
  assert.equal(surfaceDepartureField({ state: 'TAXIING', values: S({ taxiRoute: ['A'], holdShort: [E05] }) }, l), 'LTAG', 'R1 I2');
});

test('groundFieldOf (R1 I2, M7c): the end\'s field, else the one field of the hold-short list, else the filed departure', () => {
  const { groundFieldOf } = require('../src/flight/facts/surface-field.js');
  const at = (state, values) => ({ flights: { F1: { facts: { surface: { state, values: S(values), version: 1 } } } } });
  const l = fixtureLookups({ filedPlan: () => ({ departure: 'LTAG', destination: null }) });
  const none = fixtureLookups();
  assert.equal(groundFieldOf(at('HOLDING_SHORT', { runwayEnd: E23 }), 'F1', none), 'LTAG');
  assert.equal(groundFieldOf(at('TAXIING', { taxiRoute: ['A'], holdShort: [E05, E23] }), 'F1', none), 'LTAG');
  assert.equal(groundFieldOf(at('TAXIING', { taxiRoute: ['A'], holdShort: [] }), 'F1', l), 'LTAG', 'the plan\'s field');
  assert.equal(groundFieldOf(at('PARKED', {}), 'F1', l), 'LTAG');
  assert.equal(groundFieldOf(at('PARKED', {}), 'F1', none), null);
  assert.equal(groundFieldOf(at('TAXIING', { taxiRoute: ['A'], afterLanding: true }), 'F1', l), null, 'in from a landing: not the departure field');
  assert.equal(groundFieldOf(at('AIRBORNE', { departedFrom: 'LTAG' }), 'F1', l), null, 'not on the ground');
  assert.equal(groundFieldOf(at('PARKED', {}), 'F2', l), null, 'no such flight');
});
