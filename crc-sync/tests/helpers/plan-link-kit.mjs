// The plan link's test kit (STATE-MODEL-PLAN-S2 Task 11): the flight store kit (flight-store-kit.mjs) with a plan link
// over the facility directory's routing, the fixture Lookups bound to the link's planTarget and filedPlan (as Task 14
// binds them), a fake SOT whose `send` answers what the test sets, and DD1801 plan records as the SOT keeps them.
// The wall clock starts 2026-12-08 12:00Z; the default plan departs LTAG at 1230Z that day (DOF), so it is inside its
// post window (45 min before, 120 min after). `t.now` is the mission clock (ms), `t.wall` the wall clock.
import { createRequire } from 'node:module';
import { storeKit, directoryOf } from './flight-store-kit.mjs';
import { fixtureLookups, INCIRLIK_ROLES } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createPlanLink } = require('../../src/flight-runtime/plans/plan-link.js');
const { createPlanRouting } = require('../../src/flight-runtime/plans/routing.js');
const { ROLES } = require('../../src/facility/roles.js');

export const WALL0 = Date.UTC(2026, 11, 8, 12, 0);
export const MIN = 60000;

/** A DD1801 plan as the SOT answers it. */
export const plan = (over = {}) => ({
  id: 17, aircraftId: 'VIPER11', flightRules: 'I', typeOfFlight: 'M', numAircraft: 1, aircraftType: 'F16', wtc: 'M',
  equipment: 'SDG', depAerodrome: 'LTAG', depTime: '1230', destAerodrome: 'LTAG', route: 'TARSU KEMER', levelUnit: 'F',
  levelValue: '250', otherInfo: 'DOF/261208', status: 'submitted', submittedAt: '2026-12-08T10:00:00.000Z',
  submittedBy: { name: 'pilot' }, ...over,
});

/** A fresh `flight-plans.dd1801` answer. */
export const answer = (...plans) => ({ state: 'OK', value: plans, asOf: '2026-12-08T12:00:00.000Z' });

/** Let the outbox's promises run. */
export async function flush(times = 5) {
  for (let i = 0; i < times; i++) await new Promise(r => setImmediate(r));
}

/**
 * @param {{ names?: string[], sendAnswer?: (body) => any, kit?: object, directory?: object, routing?: object, cover?: object, roles?: object }} [o]
 *   `names` the facility fixtures (or `directory` itself), `sendAnswer` what the fake SOT answers a send (default 200),
 *   `kit` an existing kit (a restart over the same files), `routing` createPlanRouting's options (field owner, ship
 *   test), `cover` the approach cover (`{ coverOf, centersOf }`; none by default), `roles` more Positions of `directory` with their roles
 */
export function planKit({ names = ['incirlik', 'center', 'konya'], sendAnswer = () => ({ ok: true, seq: 1 }), kit: given,
  directory, routing = {}, cover, roles: more = {} } = {}) {
  const kit = given ?? storeKit({ directory: directory ?? directoryOf(names), wall: WALL0 });
  const roles = { ...INCIRLIK_ROLES, KONYA_OPS: ROLES.OPS, KONYA_CD: ROLES.CD, KONYA_AP: ROLES.AP, CTR: ROLES.CTR, ...more };
  let link = null;
  const lookupsFor = (world) => fixtureLookups({ roles, planTarget: (id) => link.planTargetOf(id), filedPlan: (id) => link.filedPlanOf(id),
    adoptablePlan: (id, hat) => link.adoptablePlanOf(id, hat, world) });
  const store = kit.make({ lookupsFor });
  const sends = [];
  const sot = { send: (domain, item, body) => { sends.push({ domain, item, body }); return sendAnswer(body, sends.length); } };
  const log = { warn: (m, d) => kit.logs.push(['warn', m, d]), error: (m, d) => kit.logs.push(['error', m, d]) };
  link = createPlanLink({ store, routing: createPlanRouting(kit.directory, { log, ...routing }), sot, codes: kit.codeAllocator,
    clock: { now: () => kit.t.now }, wallClock: { now: () => kit.t.wall }, log, cover });
  return { kit, store, link, sends, t: kit.t, logs: kit.logs };
}

/** The flights of the store's world with `callsign`, oldest first. */
export const flightsNamed = (store, callsign) => Object.values(store.world().flights).filter(f => f.callsign === callsign);
