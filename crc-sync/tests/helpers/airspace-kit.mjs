// A started airspace reader on the fake SOT with a flight store behind it, for the tests of changes and the wire. The real clock
// is REAL ms; mission time is an hour behind it, so a typed 1842 is 1942 real.
import { createRequire } from 'node:module';
import { AREAS, THEATER, at } from './airspaces.mjs';
import { fakeAirspaceSot, bookingRecord, settled } from './fake-airspace-sot.mjs';
import { storeKit, create, ok, flightNamed, directoryOf } from './flight-store-kit.mjs';
import { fixtureLookups, INCIRLIK_ROLES } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createAirspace } = require('../../src/airspace/index.js');
const { createChanges } = require('../../src/airspace/changes.js');
const { createAirspaceWire } = require('../../src/airspace/wire.js');
const { airspaceLookups } = require('../../src/flight-runtime/airspace-lookups.js');
const { ROLES } = require('../../src/efsp/authority/roles.js');

const HOUR = 3600_000;
/** The real instant of a mission time of the test day. */
export const real = (hhmm, day = 0) => at(hhmm, day) + HOUR;
/** A booking of MOAE by mission times. */
export const booked = (id, block, from, to, callsigns = [], day = 0, airspaceId = 'MOAE') => bookingRecord(id, airspaceId, block.floor, block.ceiling, real(from, day), real(to, day), callsigns);
export const as = (...hats) => ({ controllerId: 'REAPER', hats });

export async function airspaceKit({ areas = AREAS, bookings = [], now = '1842', sot: given } = {}) {
  const base = storeKit({ now: at(now), wall: real(now) });
  const sot = given === undefined ? fakeAirspaceSot({ areas, bookings, now: () => base.t.wall }) : given;
  const log = { warn: (m, d) => base.logs.push([m, d]), error: (m, d) => base.logs.push([m, d]), info: () => {} };
  const airspace = createAirspace({ directory: directoryOf(), theater: () => THEATER, wallClock: { now: () => base.t.wall }, groundFt: () => null, log });
  const points = new Map();
  const track = (id) => points.get(id) ?? null;
  const lookupsFor = () => fixtureLookups({ roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, ...airspaceLookups(airspace.areas), track });
  const store = base.make({ lookupsFor });
  airspace.start(sot);
  await settled();
  const deps = { airspace, theater: () => THEATER, store, lookupsFor, hatsOf: (s) => s.hats, clock: { now: () => base.t.now }, wallClock: { now: () => base.t.wall },
    transitionAltFt: () => 10000, sot, log };
  const k = { sot, airspace, areas: airspace.areas, store, points, t: base.t, logs: base.logs, lookupsFor, deps, changes: createChanges(deps) };
  k.run = (session, change) => k.changes.run(session, change);
  k.say = (text, ...hats) => k.run(as(...(hats.length ? hats : ['OPS'])), { kind: 'line', text });
  k.make = (callsign, extra = {}) => { ok(store, create('CD', callsign, extra)); return flightNamed(store, callsign).id; };
  k.entries = () => Object.values(store.world().relations).filter(r => r.kind === 'airspaceEntry').map(r => [r.parties[0].flightId, r.state, r.values.bookingId, r.values.reason ?? r.values.by]);
  return k;
}

/** The kit with the airspace messages on it. */
export async function airspaceWireKit(d) {
  const k = await airspaceKit(d);
  const wire = createAirspaceWire({ areas: k.areas, changes: k.changes, hatsOf: k.deps.hatsOf, world: () => k.store.world(),
    pointOf: (id) => k.points.get(id) ?? null, clock: k.deps.clock, wallClock: k.deps.wallClock });
  return { ...k, wire };
}

/** Lets a flight in: OPS into its own areas, CD, which has the kit's flights, into an IR route or Class B. */
export const entered = (k, flightId, airspace, bookingId = null, hat = k.areas.get(airspace).kind === 'AREA' ? 'OPS' : 'CD') => ok(k.store, { source: 'controller', hat, sessionHats: [hat], subjectId: flightId,
  relation: 'airspaceEntry', kind: 'grant', args: { airspace, bookingId } });
