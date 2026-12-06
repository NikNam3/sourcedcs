// The Lookups and Ctx of the flight machines' tests (STATE-MODEL-PLAN-S1 Task 1 and shared shapes): the Incirlik
// example of docs/wip/DES-STATE-MODEL.md §6.4. Positions OPS CD GC LC AP PAR, each its own role, all staffed, all
// working the one field LTAG (towered; movement area GC, runways LC; runway ends LTAG/05 and LTAG/23, release owner AP
// on both, switch AUTO); the transfer routes exactly as §6.4 lists them; daylight DAY; no track (null), no flight
// inside an airspace, no plan posting target. Anything unknown answers null, false or [], never a guess.
//
// fixtureLookups(over) replaces any member: `fixtureLookups({ daylight: () => 'NIGHT' })`.
// fixtureCtx(over) is `{ now: 0, nextId, lookups: fixtureLookups(), world: emptyWorld(), ...over }`; nextId counts
// one counter across prefixes: nextId('x') -> 'x1', nextId('x') -> 'x2', nextId('r') -> 'r3'.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLES } = require('../../src/efsp/authority/roles.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');

export const INCIRLIK_POSITIONS = Object.freeze(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
export const INCIRLIK_FIELD = 'LTAG';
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

const isPos = (id) => INCIRLIK_POSITIONS.includes(id);
const isEnd = (end) => INCIRLIK_RUNWAY_ENDS.includes(end);
const isField = (id) => id === INCIRLIK_FIELD;

/** The Lookups of the Incirlik example, `over` replacing any member. */
export function fixtureLookups(over = {}) {
  return {
    isPosition: (id) => isPos(id),
    roleOf: (id) => (isPos(id) ? ROLES[id] : null),
    staffed: (id) => isPos(id),
    routes: (from) => INCIRLIK_ROUTES.filter(r => r.from === from).map(r => structuredClone(r)),
    isFix: (name) => INCIRLIK_FIXES.includes(name),
    fieldOf: (end) => (isEnd(end) ? INCIRLIK_FIELD : null),
    towered: (field) => isField(field),
    fieldsOf: (id) => (isPos(id) ? [INCIRLIK_FIELD] : []),
    runwayOwner: (field) => (isField(field) ? 'LC' : null),
    movementAreaOwner: (field) => (isField(field) ? 'GC' : null),
    releaseOwner: (end) => (isEnd(end) ? 'AP' : null),
    planTarget: () => null,
    releaseSwitch: (end) => (isEnd(end) ? 'AUTO' : null),
    luawRules: () => ({ nightIntersections: [], notVisible: [] }),
    daylight: () => 'DAY',
    track: () => null,
    inAirspace: () => false,
    ...over,
  };
}

/** The Ctx of a test: time 0, a fresh id counter, the Incirlik lookups, an empty world; `over` replaces any member. */
export function fixtureCtx(over = {}) {
  let n = 0;
  return { now: 0, nextId: (prefix) => `${prefix}${++n}`, lookups: fixtureLookups(), world: emptyWorld(), ...over };
}
