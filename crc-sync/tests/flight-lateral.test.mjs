// The lateral fact and the ROUTE block (STATE-MODEL-PLAN-S1 Task 3; docs/wip/DES-STATE-MODEL.md §5.2 lateral) and its
// grammar. Rulings: questions.md Q4 (re-entry, strict args), Q8 (cancelSid, the altitude a vector off a SID needs),
// Q9 (a hold takes an EFC or "no delay expected").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable, deepFreeze } from './helpers/flight-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { grammarTable, withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const lateral = require('../src/flight/facts/lateral.js');
const { trimTo } = require('../src/flight/facts/lateral-route.js');
const lateralGrammar = require('../src/flight/grammar/lateral.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { hhmmToMs } = require('../src/flight/grammar/time.js');

const L = (over = {}) => ({ route: [], instruction: null, sid: null, heading: null, fix: null, hold: null,
  approach: null, ...over });
const R = ['TARSU', 'UA1', 'KEMER', 'MANAZ'];
const SID = 'TARSU1A';
const ADANA = { lookups: fixtureLookups({ fixes: ['ADANA'] }) };
const HOLD = { fix: 'TARSU', dir: null, legNm: null, legMin: null, turns: 'R', efc: 1000, noDelay: false, via: null };
const ILS05 = { type: 'ILS', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
const CO = { kind: 'climbOut', text: 'RH 030' };
const climbVia = (alt) => withFlight({ vertical: { state: 'CLIMB_VIA', values: { alt } } });
const Q8 = 'BAD_ARGS';

test('lateral is registered, starts on an empty route, and names its writers', () => {
  assert.equal(FLIGHT_FACTS.lateral, lateral);
  assert.deepEqual(lateral.initial(), { state: 'ROUTE', values: L() });
  const ctlWorld = [{ by: 'controlHolder' }, { by: 'world' }];
  for (const [kind, w] of Object.entries(lateral.writers)) {
    const want = ['cancelSid', 'flyClimbOut'].includes(kind) ? { by: 'world' } : kind === 'missed' ? ctlWorld : { by: 'controlHolder' };
    assert.deepEqual(w, want, kind);
  }
});

test('trimTo: the route from a fix on it, or null; the input is not touched', () => {
  const route = deepFreeze([...R]);
  assert.deepEqual(trimTo(route, 'KEMER'), ['KEMER', 'MANAZ']);
  assert.deepEqual(trimTo(route, 'TARSU'), R);
  assert.equal(trimTo(route, 'ADANA'), null);
  assert.equal(trimTo([], 'TARSU'), null);
});

test('lateral transitions', (t) => factTable(t, lateral, [
  // route
  ['4-2-1, 4-4-1', ['ROUTE', L()], 'route', { route: R }, ['ROUTE', L({ route: R })]],
  ['4-2-1, 4-4-1 (with its SID)', ['ROUTE', L()], 'route', { route: R, sid: SID }, ['ROUTE', { route: R, sid: SID }]],
  ['4-2-1, 4-4-1 (a new route ends the hold)', ['HOLDING', L({ route: ['KEMER'], hold: HOLD })], 'route', { route: R },
    ['ROUTE', L({ route: R })]],
  ['4-4-1 (a fix the lookups do not know)', ['ROUTE', L()], 'route', { route: ['TARSU', 'NOWHERE'] }, 'UNKNOWN_FIX'],
  ['4-4-1 (an empty route)', ['ROUTE', L()], 'route', { route: [] }, 'BAD_ARGS'],
  ['4-4-1 (unknown arg key; Q4 b)', ['ROUTE', L()], 'route', { route: R, via: 'X' }, 'BAD_ARGS'],
  // direct
  ['4-4-6 (DES §5.2 lateral: DCT to a fix on the route trims it)', ['ROUTE', L({ route: R, sid: SID })], 'direct', { fix: 'KEMER' },
    ['ROUTE', { route: ['KEMER', 'MANAZ'], sid: SID, fix: null, instruction: { kind: 'direct', fix: 'KEMER' } }]],
  ['4-4-6 (off the route: DIRECT, the route kept behind)', ['ROUTE', L({ route: R })], 'direct', { fix: 'ADANA' },
    ['DIRECT', { route: R, fix: 'ADANA' }], ADANA],
  ['4-4-6 ("proceed direct" an airport: DIRECT, the route kept behind)', ['ROUTE', L({ route: R })], 'direct', { fix: 'LTAG' },
    ['DIRECT', { route: R, fix: 'LTAG', instruction: { kind: 'direct', fix: 'LTAG' } }]],
  ['4-4-6 (neither a fix nor an airport)', ['ROUTE', L({ route: R })], 'direct', { fix: 'LTXX' }, 'UNKNOWN_FIX'],
  ['4-4-6 (from a vector back onto the route)', ['VECTORED', L({ route: R, heading: 90 })], 'direct', { fix: 'MANAZ' },
    ['ROUTE', { route: ['MANAZ'], heading: null }]],
  ['4-4-6 (from DIRECT to the next off-route fix)', ['DIRECT', L({ route: R, fix: 'ADANA' })], 'direct', { fix: 'KEMER' },
    ['ROUTE', { route: ['KEMER', 'MANAZ'], fix: null }], ADANA],
  ['4-4-6 (unknown fix)', ['ROUTE', L({ route: R })], 'direct', { fix: 'NOWHERE' }, 'UNKNOWN_FIX'],
  ['4-4-6 (an airway is not a fix)', ['ROUTE', L({ route: R })], 'direct', { fix: 'UA1' }, 'UNKNOWN_FIX'],
  // heading
  ['5-6-1, 5-6-2 (direction of turn and heading)', ['ROUTE', L({ route: R, sid: SID })], 'heading', { heading: 90, turn: 'L' },
    ['VECTORED', { route: R, sid: SID, heading: 90, instruction: { kind: 'heading', heading: 90, turn: 'L', alt: null } }]],
  ['5-6-2 (360 is north)', ['VECTORED', L({ heading: 90 })], 'heading', { heading: 360 }, ['VECTORED', { heading: 360 }]],
  ['5-6-2 (heading 0)', ['ROUTE', L()], 'heading', { heading: 0 }, 'BAD_ARGS'],
  ['5-6-2 (heading 361)', ['ROUTE', L()], 'heading', { heading: 361 }, 'BAD_ARGS'],
  ['5-6-2 (turn L or R)', ['ROUTE', L()], 'heading', { heading: 90, turn: 'X' }, 'BAD_ARGS'],
  ['4-3-2 c 1 (a) (off a SID on CLIMB_VIA without a top: assign an altitude; Q8)', ['ROUTE', L({ route: R, sid: SID })], 'heading',
    { heading: 90 }, { refusal: Q8, detail: 'assign an altitude (4-3-2 c 1 a)' }, climbVia(null)],
  ['4-3-2 c 1 (a) (the altitude given with the vector; Q8)', ['ROUTE', L({ route: R, sid: SID })], 'heading', { heading: 90, alt: 50 },
    ['VECTORED', { instruction: { kind: 'heading', heading: 90, turn: null, alt: 50 } }], climbVia(null)],
  ['4-3-2 c 1 (a) (the via clearance\'s top altitude stands; Q8)', ['ROUTE', L({ route: R, sid: SID })], 'heading', { heading: 90 },
    ['VECTORED', { heading: 90 }], climbVia(230)],
  ['4-3-2 c 1 (a) (no SID: nothing to cancel; Q8)', ['ROUTE', L({ route: R })], 'heading', { heading: 90 }, ['VECTORED', { heading: 90 }], climbVia(null)],
  ['5-6-1, 5-6-2 (a vector after the approach clearance drops it; ruling 8)', ['APPROACH_CLEARED', L({ route: R, approach: ILS05 })],
    'heading', { heading: 270 }, ['VECTORED', { route: R, heading: 270, approach: null }]],
  // runwayHeading
  ['TBL 2-3-12 RH', ['ROUTE', L({ route: R })], 'runwayHeading', {}, ['VECTORED', { heading: 'RH', instruction: { kind: 'runwayHeading', alt: null } }]],
  ['4-3-2 c 1 (a) (runway heading off a SID needs an altitude too; Q8)', ['ROUTE', L({ route: R, sid: SID })], 'runwayHeading', {}, Q8, climbVia(null)],
  ['TBL 2-3-12 RH (a bare RH on runway heading changes nothing; Q4 a)',
    ['VECTORED', L({ route: R, heading: 'RH', instruction: { kind: 'runwayHeading', alt: null } })], 'runwayHeading', {}, 'BAD_TRANSITION'],
  ['TBL 2-3-12 RH (RH with an altitude is a new instruction; Q4 a)',
    ['VECTORED', L({ route: R, heading: 'RH', instruction: { kind: 'runwayHeading', alt: null } })], 'runwayHeading', { alt: 40 },
    ['VECTORED', { heading: 'RH', instruction: { kind: 'runwayHeading', alt: 40 } }]],
  ['TBL 2-3-12 RH (with an altitude; Q8)', ['ROUTE', L({ route: R, sid: SID })], 'runwayHeading', { alt: 40 }, ['VECTORED', { heading: 'RH' }], climbVia(null)],
  // resume
  ['P/CG RESUME OWN NAVIGATION', ['VECTORED', L({ route: R, heading: 90 })], 'resume', {}, ['ROUTE', { route: R, heading: null, instruction: null }]],
  ['P/CG RESUME OWN NAVIGATION (from DIRECT)', ['DIRECT', L({ route: R, fix: 'ADANA' })], 'resume', {}, ['ROUTE', { route: R, fix: null }]],
  ['P/CG RESUME OWN NAVIGATION (a hold ends with a new clearance)', ['HOLDING', L({ route: R, hold: { fix: 'ADANA', dir: null, legNm: null, legMin: null, turns: 'R', efc: null, noDelay: true, via: null } })], 'resume', {}, 'IN_A_HOLD'],
  ['P/CG RESUME OWN NAVIGATION (already on the route)', ['ROUTE', L({ route: R })], 'resume', {}, 'BAD_TRANSITION'],
  // hold
  ['4-6-1, 4-6-4, TBL 2-3-11 H', ['ROUTE', L({ route: R })], 'hold', { fix: 'TARSU', turns: 'R', efc: 1000 },
    ['HOLDING', { route: R, hold: HOLD }]],
  ['4-6-1 c, 4-6-4 (no delay expected; Q9)', ['ROUTE', L()], 'hold', { fix: 'KEMER', dir: 'NE', legNm: 10, turns: 'L', noDelay: true },
    ['HOLDING', { hold: { ...HOLD, fix: 'KEMER', dir: 'NE', legNm: 10, turns: 'L', efc: null, noDelay: true } }]],
  ['4-6-1 c (neither EFC nor no delay)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'R' }, 'HOLD_NEEDS_EFC'],
  ['4-6-1 c (an EFC still to come)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'R', efc: 1000 }, 'BAD_ARGS', { now: 1000 }],
  ['4-6-1 c (both EFC and no delay)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'R', efc: 1000, noDelay: true }, 'BAD_ARGS'],
  ['4-6-1 (unknown fix)', ['ROUTE', L()], 'hold', { fix: 'NOWHERE', turns: 'R', efc: 1000 }, 'UNKNOWN_FIX'],
  ['4-6-4 (leg in miles or minutes, not both)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'R', efc: 1000, legNm: 10, legMin: 1 }, 'BAD_ARGS'],
  ['4-6-4 (direction of holding)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'R', efc: 1000, dir: 'UP' }, 'BAD_ARGS'],
  ['4-6-4 (turns)', ['ROUTE', L()], 'hold', { fix: 'TARSU', turns: 'X', efc: 1000 }, 'BAD_ARGS'],
  // approach
  ['4-8-1, 4-8-6, 4-8-7, 7-4-1', ['VECTORED', L({ heading: 90 })], 'approach', { type: 'ILS', runwayEnd: 'LTAG/05' },
    ['APPROACH_CLEARED', { approach: { ...ILS05, joins: { heading: 90 } }, heading: null }]],
  ['4-8-6 (circling), 4-8-1 b 2 (maintain until established)', ['ROUTE', L()], 'approach',
    { type: 'VA', runwayEnd: 'LTAG/23', circling: true, maintainUntilEstablished: 30, speedRestated: true },
    ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'VA', runwayEnd: 'LTAG/23', circling: true, maintainUntilEstablished: 30 } }]],
  ['4-8-1 (a new approach clearance replaces the old; Q4 a)', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'approach',
    { type: 'PA', runwayEnd: 'LTAG/05', straightIn: true }, ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'PA', straightIn: true } }]],
  ...['PARKED', 'TAXIING', 'LUAW'].map(state => ['4-8-1 (in flight only)', ['ROUTE', L()], 'approach', { type: 'ILS', runwayEnd: 'LTAG/05' },
    'BAD_TRANSITION', withFlight({ surface: { state } })]),
  ['4-8-1 (airborne)', ['ROUTE', L()], 'approach', { type: 'ILS', runwayEnd: 'LTAG/05' }, ['APPROACH_CLEARED'],
    withFlight({ surface: { state: 'AIRBORNE' } })],
  ['TBL 2-3-12 (an approach type it does not list)', ['ROUTE', L()], 'approach', { type: 'MLS', runwayEnd: 'LTAG/05' }, 'BAD_ARGS'],
  ['4-8-1 (direct a fix: it joins there)', ['DIRECT', L({ fix: 'TARSU' })], 'approach', { type: 'TAC', start: 'LO', runwayEnd: 'LTAG/05' },
    ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'TAC', start: 'LO', joins: { fix: 'TARSU' } } }]],
  ['4-8-1 a 1 b (HI or LO of the chart)', ['ROUTE', L()], 'approach', { type: 'ILS', start: 'HI', runwayEnd: 'LTAG/05' },
    ['APPROACH_CLEARED', { approach: { ...ILS05, start: 'HI' } }]],
  ['4-8-1 a 1 b', ['ROUTE', L()], 'approach', { type: 'PA', start: 'HI', runwayEnd: 'LTAG/05' }, 'BAD_ARGS'],
  ['4-8-1 (a runway end the lookups do not know)', ['ROUTE', L()], 'approach', { type: 'ILS', runwayEnd: 'LTAG/14' }, 'BAD_ARGS'],
  ['4-8-1 note, 4-8-6 (straight-in or circling, not both)', ['ROUTE', L()], 'approach',
    { type: 'ILS', runwayEnd: 'LTAG/05', straightIn: true, circling: true }, 'BAD_ARGS'],
  // cancelApproach
  ['4-8-1 (cancel approach clearance)', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'cancelApproach', {},
    ['VECTORED', { approach: null, heading: null }]],
  ['4-8-1 (no approach cleared)', ['VECTORED', L({ heading: 90 })], 'cancelApproach', {}, 'BAD_TRANSITION'],
  // missed
  ['AIM 5-4-21, TBL 2-3-12 MA', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'missed', {}, ['MISSED_APPROACH', { approach: ILS05 }]],
  ['AIM 5-4-21 (no approach to miss)', ['ROUTE', L()], 'missed', {}, 'BAD_TRANSITION'],
  // climbOut
  ['4-8-12', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'climbOut', { text: 'RH 030' },
    ['APPROACH_CLEARED', { approach: ILS05, instruction: { kind: 'climbOut', text: 'RH 030' } }]],
  ['4-8-12 (other instructions, before the threshold)', ['APPROACH_CLEARED', L({ approach: ILS05, instruction: CO })], 'climbOut', { text: 'H090 040' },
    ['APPROACH_CLEARED', { approach: ILS05, instruction: { kind: 'climbOut', text: 'H090 040' } }]],
  ['AIM 5-4-21 (the missed approach is still there to fly, 4-8-9 a)', ['APPROACH_CLEARED', L({ approach: ILS05, instruction: CO })], 'missed', {},
    ['MISSED_APPROACH', { approach: ILS05, instruction: { kind: 'missed' } }]],
  ['4-8-1 (the approach clearance can still be cancelled)', ['APPROACH_CLEARED', L({ approach: ILS05, instruction: CO })], 'cancelApproach', {},
    ['VECTORED', { approach: null }]],
  // flyClimbOut (the effect of passing the threshold)
  ['4-8-12 (past the threshold it is a departure)', ['APPROACH_CLEARED', L({ approach: ILS05, instruction: CO })], 'flyClimbOut', {},
    ['CLIMB_OUT', { approach: ILS05, instruction: CO }]],
  ['4-8-12 (no climb-out instructions)', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'flyClimbOut', {}, 'BAD_TRANSITION'],
  ['4-8-12 (before final descent of a cleared approach only)', ['ROUTE', L()], 'climbOut', { text: 'RH 030' }, 'BAD_TRANSITION'],
  ['4-8-12 (the instructions are text)', ['APPROACH_CLEARED', L({ approach: ILS05 })], 'climbOut', { text: '' }, 'BAD_ARGS'],
  // cancelSid (the effect of a vector off a SID, Task 13 row 1)
  ['4-3-2 c 1 (a) (the vector cancels the DP; Q8)', ['VECTORED', L({ route: R, sid: SID, heading: 90 })], 'cancelSid', {},
    ['VECTORED', { route: R, sid: null, heading: 90 }]],
  ['4-3-2 c 1 (a) (no SID to cancel)', ['VECTORED', L({ heading: 90 })], 'cancelSid', {}, 'BAD_TRANSITION'],
]));

const NOW = 20_000 * 86_400_000 + 12 * 3_600_000;   // a UTC day at 12:00
const R1 = { kind: 'place', id: 'R-1', placeKind: 'airspace', binding: null, position: null, values: {}, facts: {} };
const FIELD = { kind: 'place', id: 'LTAG', placeKind: 'field', binding: null, position: null, values: {}, facts: {} };
const withAreas = () => {
  const ctx = withFlight({});
  ctx.world.places = { 'R-1': R1, LTAG: FIELD };
  return ctx;
};

const cleared = (type) => withFlight({ lateral: { state: 'APPROACH_CLEARED', values: { approach: { type, runwayEnd: 'LTAG/23' } } } });
const withEnds = () => { const c = withFlight({}); for (const id of ['LTAG/05', 'LTAG/23']) c.world.places[id] = { id, placeKind: 'runwayEnd', facts: {} }; return c; };

test('lateral grammar', (t) => grammarTable(t, lateralGrammar, [
  ['4-4-6', 'DCT KEMER', { kind: 'direct', args: { fix: 'KEMER' } }],
  ['4-4-6', 'DCT', 'BAD_ARGS'],
  ['4-4-6', 'DCT KEMER MANAZ', 'BAD_ARGS'],
  ['local', 'VIA TARSU UA1 KEMER MANAZ', { kind: 'route', args: { route: R } }],
  ['local', 'VIA SID TARSU1A TARSU UA1 KEMER', { kind: 'route', args: { route: ['TARSU', 'UA1', 'KEMER'], sid: SID } }],
  ['local', 'VIA', 'BAD_ARGS'],
  ['TBL 2-3-12 TL/TR', 'L090', { kind: 'heading', args: { heading: 90, turn: 'L' } }],
  ['TBL 2-3-12 TL/TR', 'R270 050', { kind: 'heading', args: { heading: 270, turn: 'R', alt: 50 } }],
  ['local', 'H090', { kind: 'heading', args: { heading: 90, turn: null } }],
  ['local', 'H090 5000', 'BAD_ARGS'],
  ['local', 'H090 050 X', 'BAD_ARGS'],
  ['TBL 2-3-12 RH', 'RH', { kind: 'runwayHeading', args: {} }],
  ['TBL 2-3-12 RH', 'RH 040', { kind: 'runwayHeading', args: { alt: 40 } }],
  ['local', 'RON', { kind: 'resume', args: {} }],
  ['local', 'RON X', 'BAD_ARGS'],
  ['TBL 2-3-11 H', 'H TARSU EFC 1230', { kind: 'hold', args: { fix: 'TARSU', turns: 'R', efc: hhmmToMs('1230', NOW) } }, { now: NOW }],
  ['TBL 2-3-11 H', 'H TARSU NE 10NM L EFC 1230', { kind: 'hold', args: { fix: 'TARSU', dir: 'NE', legNm: 10, turns: 'L', efc: hhmmToMs('1230', NOW) } }, { now: NOW }],
  ['TBL 2-3-11 H', 'H KEMER 1.5M NDE', { kind: 'hold', args: { fix: 'KEMER', legMin: 1.5, turns: 'R', noDelay: true } }],
  ['TBL 2-3-11 H', 'H TARSU', { kind: 'hold', args: { fix: 'TARSU', turns: 'R' } }],
  ['TBL 2-3-11 H', 'H TARSU EFC 2460', 'BAD_ARGS'],
  ['TBL 2-3-11 H', 'H TARSU NE SW NDE', 'BAD_ARGS'],
  ['TBL 2-3-11 H', 'H TARSU NDE FOO', 'BAD_ARGS'],
  ['TBL 2-3-11 H', 'H', 'BAD_ARGS'],
  ['TBL 2-3-12', 'ILS 05', { kind: 'approach', args: { type: 'ILS', runwayEnd: 'LTAG/05' } }],
  ['4-8-1 a 1 b', 'HI TAC 05', { kind: 'approach', args: { type: 'TAC', runwayEnd: 'LTAG/05', start: 'HI' } }],
  ['4-8-1 a 1 b', 'LO LOC 23 030', { kind: 'approach', args: { type: 'LOC', runwayEnd: 'LTAG/23', maintainUntilEstablished: 30, start: 'LO' } }],
  ['4-8-1 a 1 b (the runway it is cleared to)', 'HI TAC', { kind: 'approach', args: { type: 'TAC', runwayEnd: 'LTAG/23', start: 'HI' } }, cleared('ILS')],
  ['4-8-1 a 1 b (no chart, no HI or LO)', 'HI VA 05', 'BAD_ARGS'],
  ['4-8-1 a 1 b', 'LO', 'BAD_ARGS'],
  ['TBL 2-3-12', 'PA 23 SI', { kind: 'approach', args: { type: 'PA', runwayEnd: 'LTAG/23', straightIn: true } }],
  ['TBL 2-3-12', 'VA 05 CIR 030', { kind: 'approach', args: { type: 'VA', runwayEnd: 'LTAG/05', circling: true, maintainUntilEstablished: 30 } }],
  ['TBL 2-3-12', 'RNAV 23 SS', { kind: 'approach', args: { type: 'RNAV', runwayEnd: 'LTAG/23', sidestep: true } }],
  ['TBL 2-3-12', 'ILS LTAG/23', { kind: 'approach', args: { type: 'ILS', runwayEnd: 'LTAG/23' } }],
  ['TBL 2-3-12; H221 (M10: a bare runway with no field is a parse refusal)', 'ILS 05', 'BAD_ARGS', { hat: null }],
  ['TBL 2-3-12', 'ILS 05', { refusal: 'CHOOSE', candidates: ['LTAG/05', 'LTAN/05'] }, { lookups: fixtureLookups({ fieldsOf: () => ['LTAG', 'LTAN'] }) }],
  ['TBL 2-3-12 (no runway to take, none to choose from)', 'ILS', 'BAD_ARGS'],
  ['TBL 2-3-12 (the runway left out is a choice, what follows stays)', 'ILS 030', { refusal: 'CHOOSE', candidates: ['05', '23'] }, withEnds()],
  ['TBL 2-3-12 (the runway it is cleared to)', 'VA', { kind: 'approach', args: { type: 'VA', runwayEnd: 'LTAG/23' } }, cleared('ILS')],
  ['TBL 2-3-12', 'ILS X5', 'BAD_ARGS'],
  ['TBL 2-3-12', 'ILS 05 SI SI', 'BAD_ARGS'],
  ['TBL 2-3-12', 'ILS 05 FOO', 'BAD_ARGS'],
  ['local', 'X ILS', { kind: 'cancelApproach', args: {} }, cleared('ILS')],
  ['local (X names what it cancels)', 'X VA', 'BAD_ARGS', cleared('ILS')],
  ['local', 'X ILS 05', 'BAD_ARGS', cleared('ILS')],
  ['TBL 2-3-12 MA', 'MA', { kind: 'missed', args: {} }],
  ['local', 'CO RH 030 THEN DCT TARSU', { kind: 'climbOut', args: { text: 'RH 030 THEN DCT TARSU' } }],
  ['local', 'CO', 'BAD_ARGS'],
], { hat: 'AP' }));

test('a strip stored before HI and LO keeps its approach', () => {
  const { start, joins, ...before } = ILS05;
  assert.deepStrictEqual([start, joins], [null, null]);
  const step = lateral.persist.migrate[1];
  assert.deepStrictEqual(step({ state: 'APPROACH_CLEARED', values: L({ approach: before }) }).values.approach, ILS05);
  assert.equal(step({ state: 'ROUTE', values: L() }).values.approach, null);
});
