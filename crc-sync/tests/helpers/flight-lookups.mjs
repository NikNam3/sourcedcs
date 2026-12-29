// The Lookups and Ctx of the flight machines' tests (STATE-MODEL-PLAN-S1 Task 1 and shared shapes): the Incirlik
// example of docs/wip/DES-STATE-MODEL.md §6.4. Positions OPS CD GC LC AP PAR, each its own role, all staffed, all
// working the one field LTAG (towered; movement area GC, runways LC; runway ends LTAG/05 and LTAG/23, release owner AP
// on both, switch AUTO); the transfer routes exactly as §6.4 lists them; daylight DAY; no track (null), no flight
// inside an airspace, no plan posting target; CD may make a flight (mayCreate); every Position is of the Facility
// INCIRLIK (facilityOf, STATE-MODEL-PLAN-S2 Task 5); no filed plan (filedPlan null); isSharedCode the real
// us-special-codes.js one. Anything unknown answers null, false or []. The answers are questions.md Q3's (binding);
// runwayEnds and positionsWithRole are Q3/Q13/Q27's. A read of the world (the departure and destination field, the
// release switch, who holds a code) is not a lookup (mid review R2 M6): src/flight/world-reads.js reads the test's
// world, so a test sets the world (a runway end place, a flight's surface, a filed plan through `filedPlan`); the old
// members `departureField`, `destinationField`, `releaseSwitch`, `codeHeldBy` and the `world` key throw if given.
//
// fixtureLookups(over) replaces any member: `fixtureLookups({ daylight: () => 'NIGHT' })`. Three keys of `over` are
// data, not members: `fixes` adds fixes isFix knows; `roles` replaces the Position -> role map (and with it isPosition,
// roleOf, staffed, fieldsOf, facilityOf and positionsWithRole), e.g. `{ ...INCIRLIK_ROLES, LA: ROLES.LOCAL_ASSIST }`.
// twoFieldLookups(over) is that facility with a second towered field LTAN (STATE-MODEL-PLAN-S2 P1, S11): runway ends
// LTAN/05 and LTAN/23, its own tower Position PAR_TWR (role LC) working LTAN only and owning its runways and movement
// area, release owner AP; every Incirlik Position keeps LTAG. `over` as fixtureLookups' (`roles` adds to
// the two-field roles).
// The track shape the machines read (shared shapes): `{ airborne, altFt, aglFt, turning, finalNm(end), fafNm(end), … }`;
// fafNm is the FAF's distance from the threshold of `end` (null: unknown, STATE-MODEL-PLAN-S2 S10, questions.md Q7).
// routes(from, flightId, destinationField) ignores the flight: the fixture has no route between Facilities (Task 7).
// fixtureCtx(over) is `{ now: 0, nextId, lookups: fixtureLookups(), world: emptyWorld(), subjectId: null, hat: null,
// source: 'controller', ...over }`; nextId counts one counter across prefixes: 'x1', 'x2', then nextId('r') -> 'r3'.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLES } = require('../../src/facility/roles.js');
const { createThinker } = require('../../src/flight-runtime/ships/deck/thinker.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { isSharedCode, neverAssignedWhy } = require('../../src/codes/us-special-codes.js');

/** Members that read the world, gone from the Lookups (R2 M6): a test that still names one is wrong. */
const WORLD_READS = ['departureField', 'destinationField', 'releaseSwitch', 'codeHeldBy', 'world'];

export const INCIRLIK_POSITIONS = Object.freeze(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
/** Position -> role; at Incirlik each Position's role is spelled like its id (roles.js). */
export const INCIRLIK_ROLES = Object.freeze({
  OPS: ROLES.OPS, CD: ROLES.CD, GC: ROLES.GC, LC: ROLES.LC, AP: ROLES.AP, PAR: ROLES.PAR,
});
export const INCIRLIK_FIELD = 'LTAG';
export const INCIRLIK_FACILITY = 'INCIRLIK';
export const INCIRLIK_RUNWAY_ENDS = Object.freeze(['LTAG/05', 'LTAG/23']);
export const INCIRLIK_FIXES = Object.freeze(['TARSU', 'KEMER', 'MANAZ']);

/** DES §6.4 `transfers`, verbatim. */
export const INCIRLIK_ROUTES = Object.freeze([
  { from: 'CD', to: 'GC', flow: 'outbound' },
  { from: 'GC', to: 'LC', flow: 'outbound' },
  { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true },
  { from: 'AP', to: 'LC', flow: 'inbound', controlAt: 'CHECK_IN', frequency: 'contact' },
  { from: 'AP', to: 'LC', flow: 'inbound', when: 'SFA', controlAt: { onFinalNm: 3 }, frequency: 'stays' },
  { from: 'AP', to: 'PAR', flow: 'inbound', controlAt: 'CHECK_IN' },
  { from: 'LC', to: 'GC', flow: 'inbound' },
  { from: 'LC', to: 'AP', flow: 'inbound', when: 'GO_AROUND', controlAt: 'CHECK_IN' },
].map(r => Object.freeze(r)));

const isEnd = (end) => INCIRLIK_RUNWAY_ENDS.includes(end);
const isField = (id) => id === INCIRLIK_FIELD;

/** The Lookups of the Incirlik example, `over` replacing any member. */
export function fixtureLookups(over = {}) {
  const stale = WORLD_READS.filter(k => Object.hasOwn(over, k));
  if (stale.length) throw new Error(`fixtureLookups: ${stale.join(', ')} read the world (world-reads.js), not a lookup`);
  const { fixes = [], roles = INCIRLIK_ROLES, ...members } = over;
  const isPos = (id) => typeof id === 'string' && Object.hasOwn(roles, id);
  return {
    isPosition: (id) => isPos(id),
    roleOf: (id) => (isPos(id) ? roles[id] : null),
    positionsWithRole: (role) => Object.keys(roles).filter(p => roles[p] === role),
    staffed: (id) => isPos(id),
    holderHats: (id) => (isPos(id) ? [id] : []),           // each Position its own controller (staffing.js holderHats)
    routes: (from) => INCIRLIK_ROUTES.filter(r => r.from === from).map(r => structuredClone(r)),
    noRouteWhy: () => null,                                // no airspace here
    isFix: (name) => INCIRLIK_FIXES.includes(name) || fixes.includes(name),
    isAirport: (name) => ['LTAG', 'LTAF', 'LCRA'].includes(name),
    fieldOf: (end) => (isEnd(end) ? INCIRLIK_FIELD : null),
    runwayEnds: (end) => (isEnd(end) ? [...INCIRLIK_RUNWAY_ENDS] : []),
    towered: (field) => (isField(field) ? true : null),     // null: a field it does not know (handoff, Lookups)
    fieldsOf: (id) => (isPos(id) ? [INCIRLIK_FIELD] : []),
    runwayOwner: (field) => (isField(field) ? 'LC' : null),
    movementAreaOwner: (field) => (isField(field) ? 'GC' : null),
    releaseOwner: (end) => (isEnd(end) ? 'AP' : null),
    planTarget: () => null,
    filedPlan: () => null,                                 // no filed plan (the late-bound plan reader)
    adoptablePlan: () => null,                             // no plan to adopt (the late-bound adoption reader, ADR 0191 §7)
    luawRules: () => ({ nightIntersections: [], notVisible: [], departurePointVisible: true }),
    daylight: () => 'DAY',
    track: () => null,
    shipsOf: () => [],
    tankersMax: () => 0,
    minutesToDeck: () => null,
    shipTankers: () => null,
    deckPlanOf: () => null,
    deckUnits: () => ({ here: [], left: [] }),
    deckThought: createThinker().of,
    tankerCallsign: () => null,
    procedure: () => null,                                 // no published approach
    aircraft: () => null,                                  // nobody is simulated (pilot-word.js)
    inAirspace: () => false,
    airspace: () => null,                                  // no airspaces (flight-airspace-entry.test.mjs brings its own)
    classB: () => [],
    irRoutes: () => [],
    hotAirspaces: () => [],
    classAt: () => null,
    ownersOf: () => [],
    shipIds: () => [],                                     // no ship here (ship-kit.mjs has the test one)
    shipOf: () => null,
    shipsOf: () => [],
    catapultsOf: () => [],
    isClearOfLandingArea: () => null,
    shipMotion: () => null,
    shipPosition: () => null,
    finalBearing: () => null,
    unit: () => null,
    codeOfSide: () => null,
    coastNm: () => null,
    mayCreate: (id) => id === 'CD',                        // the Facility's `create` list (S1; STATE-MODEL-PLAN-S2 Task 2)
    facilityOf: (id) => (isPos(id) ? INCIRLIK_FACILITY : null),
    isSharedCode,                                          // us-special-codes.js (world-reads.js codeHeldBy, Q35)
    neverAssignedWhy,                                      // us-special-codes.js (CODE_NOT_ASSIGNED, 5-2-3..5-2-6)
    ...members,
  };
}

export const LTAN_FIELD = 'LTAN';
export const LTAN_RUNWAY_ENDS = Object.freeze(['LTAN/05', 'LTAN/23']);
export const TWO_FIELD_ROLES = Object.freeze({ ...INCIRLIK_ROLES, PAR_TWR: ROLES.LC });

/** Incirlik plus LTAN with its own tower PAR_TWR (see the head of this file), `over` replacing any member. */
export function twoFieldLookups(over = {}) {
  const { roles = {}, ...rest } = over;
  const stale = WORLD_READS.filter(k => Object.hasOwn(rest, k));
  if (stale.length) throw new Error(`twoFieldLookups: ${stale.join(', ')} read the world (world-reads.js), not a lookup`);
  const all = { ...TWO_FIELD_ROLES, ...roles };
  const base = fixtureLookups({ roles: all, ...rest });
  const ltanEnd = (end) => LTAN_RUNWAY_ENDS.includes(end);
  const isPos = (id) => typeof id === 'string' && Object.hasOwn(all, id);
  const byField = (ltag, ltan) => (field) => (field === LTAN_FIELD ? ltan : (isField(field) ? ltag : null));
  const two = {
    fieldOf: (end) => (ltanEnd(end) ? LTAN_FIELD : (isEnd(end) ? INCIRLIK_FIELD : null)),
    runwayEnds: (end) => (ltanEnd(end) ? [...LTAN_RUNWAY_ENDS] : (isEnd(end) ? [...INCIRLIK_RUNWAY_ENDS] : [])),
    towered: byField(true, true),
    fieldsOf: (id) => (id === 'PAR_TWR' ? [LTAN_FIELD] : (isPos(id) ? [INCIRLIK_FIELD] : [])),
    runwayOwner: byField('LC', 'PAR_TWR'),
    movementAreaOwner: byField('GC', 'PAR_TWR'),
    releaseOwner: (end) => (ltanEnd(end) || isEnd(end) ? 'AP' : null),
  };
  const members = Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'fixes'));
  return { ...base, ...two, ...members };
}

/** The Ctx of a test: time 0, a fresh id counter, the Incirlik lookups, an empty world, no subject, no hat, source
 * controller. */
export function fixtureCtx(over = {}) {
  let n = 0;
  return { now: 0, nextId: (prefix) => `${prefix}${++n}`, lookups: fixtureLookups(), world: emptyWorld(), subjectId: null,
    hat: null, source: 'controller', ...over };
}
