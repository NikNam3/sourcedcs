// The ship of the carrier tests: a world with the places of the test facility files, the fixture Lookups with the
// directory's ships in them, and the engine's own apply. Nothing here knows a rule.
//   shipKit({ files, motion, now }) -> kit
//     files    facility fixtures (tests/fixtures/facility-s2), default the carrier alone
//     minutesToDeck  (ship, flightId) what the lookup answers
//     motion   what shipMotion answers: a state's name, or null (nothing known)
//     world()  the world now · fact(placeId, name) a fact · now() the clock · at(ms) sets it
//     as(hat, placeId, fact, kind, args) a controller's entry, by the version of now
//     event(placeId, fact, kind, args)   a world input
//   Both answer `{ item }` or `{ refusal, detail? … }`, and keep the new world.
//     jet({ side, type, unit, flightId }) a ship aircraft of the first ship, its id · jetNow(id) it now
//     fly(callsign, { airborne, rules, track, type, altFt }) a flight nobody holds, its id · bind(id, track) · hand(id, to) its control
//     asFlight(hat, id, fact, kind, args) a controller's entry on a flight · type(hat, id, text) a typed line
//     units    what DCS calls a unit: { 71: { callsign, type, group } }
// shipMembers() and shipFeed() put a ship into the store kit and the wire kit.
// steeredFile() and tankerFile() are her file with those keys. twoShips() is the carrier's file and a second one, CVN71, whose Positions end in _71.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fixtureLookups } from './flight-lookups.mjs';
import { trackerOf } from './tracker.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../../src/facility/directory.js');
const { initialPlaces } = require('../../src/flight-runtime/store/places.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { apply } = require('../../src/flight/engine/apply.js');
const { enterLine } = require('../../src/flight/line/index.js');
const { newFlight } = require('../../src/flight/record.js');
const { recordOf } = require('../../src/flight/engine/world.js');
const { createWorldFeed } = require('../../src/flight-runtime/world-feed/ticker.js');

export const SHIP = 'CVN72';
export const cat = (n, ship = SHIP) => `${ship}/CAT${n}`;

export const carrierFile = () => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures/facility-s2/efsp-facility-carrier.json'), 'utf8'));

/** Her file with `steering`: three escorts, two formations, DCS not told; `more` replaces keys of it. */
export const STEERING = Object.freeze({ orders: false, middle: { lat: 35.04, lon: 34.82 }, southLat: 34.45, escorts: { CG1: 'Escort CG', DDG1: 'Escort DDG 1', DDG2: 'Escort DDG 2' },
  formations: { OPS: { CG1: [271, 4.7], DDG1: [147, 6], DDG2: [180, 5] }, COLUMN: { CG1: [0, 2], DDG1: [180, 2], DDG2: [180, 4] } }, planeGuard: [165, 0.55] });
export function steeredFile(more = {}) {
  const file = carrierFile();
  file.ships[SHIP].steering = structuredClone({ ...STEERING, ...more });
  return file;
}

/** Her file with `tanker`: two S-3B, DCS not told; `more` replaces keys of it. */
export const TANKER = Object.freeze({ orders: false, type: 'S-3B Tanker', aircraft: [
  { side: '727', callsign: 'MAULER61', mhz: 311.5, tacan: { channel: 10, band: 'X', ident: 'TKR' } },
  { side: '728', callsign: 'MAULER71', mhz: 311.6, tacan: { channel: 11, band: 'X', ident: 'TKS' } }] });
export function tankerFile(more = {}, file = carrierFile()) {
  file.ships[SHIP].tanker = structuredClone({ ...TANKER, ...more });
  return file;
}

/** Her file with `rescueHelicopter`, DCS not told; it needs a `deckPlan`. `more` replaces keys of it. */
export const RESCUE = Object.freeze({ orders: false, type: 'SH-60B', side: '612', callsign: 'ANGEL51', mhz: 307.5 });
export function rescueFile(more = {}, file = deckFile()) {
  file.ships[SHIP].rescueHelicopter = structuredClone({ ...RESCUE, ...more });
  return file;
}

/** Her file with `deckPlan`: DCS shows it; `more` replaces keys of it. */
export const WING = Object.freeze(['210 F14', '403 FA18', '204 F14', '314 FA18', '308 FA18', '103 F14', '302 FA18', '321 FA18', '407 FA18', '316 FA18', '600 E2', '602 E2', '721 S3', '405 FA18', '310 FA18', '100 F14', '400 FA18', '410 FA18', '612 H60']
  .map(t => t.split(' ')).map(([side, type]) => ({ side, type })));
export function deckFile(more = {}, file = carrierFile()) {
  file.ships[SHIP].deckPlan = structuredClone({ orders: true, plan: 'NIMITZ', airWing: WING, ...more });
  return file;
}

export function twoShips() {
  const first = carrierFile();
  let text = JSON.stringify(first).replaceAll('CVN72', 'CVN71');
  for (const p of first.positions) text = text.replaceAll(`"${p}"`, `"${p}_71"`);
  const second = JSON.parse(text);
  second.positionRoles = Object.fromEntries(first.positions.map(p => [`${p}_71`, first.positionRoles[p]]));
  return [first, Object.assign(second, { facility: 'CARRIER_71', displayOrder: 10 })];
}

/** The Lookups a ship needs, from `directory`; `motionOf(ship)` answers a motion's name or null. */
export const shipMembers = (directory, motionOf) => ({
  isPosition: directory.isPosition, roleOf: directory.roleOf, positionsWithRole: directory.positionsWithRole,
  facilityOf: directory.facilityOf, mayCreate: directory.mayCreate, fieldsOf: directory.fieldsOf, shipOf: directory.shipOf, shipsOf: directory.shipsOf,
  shipIds: directory.shipIds, deckPlanOf: directory.deckPlanOf, codeOfSide: directory.codeOfSide, steeringOf: directory.steeringOf, shipPosition: () => null, shipSteering: () => null, tankersMax: directory.tankersMax, tankerCallsign: directory.tankerCallsign, minutesToDeck: () => null, shipTankers: () => null, catapultsOf: directory.catapultsOf, isClearOfLandingArea: directory.isClearOfLandingArea,
  shipMotion: (id) => (motionOf(id) ? { state: motionOf(id) } : null),
});

/** The real world feed over `store`, with no tracks and no airspace; `t` is the store kit's clock. */
export const shipFeed = (store, members, t, log) => createWorldFeed({ store, trackStore: { getAll: () => [], get: () => null, clears: 0 },
  trackView: { trackOf: () => null, forget: () => {} }, tracker: trackerOf({}, () => t.wall), lookupsFor: () => fixtureLookups(members),
  airspaces: { state: () => 'NONE', all: () => [] }, clock: { now: () => t.now }, wallClock: { now: () => t.wall }, log });

export function shipKit({ files = [carrierFile()], motion = 'STEADY', now = 0, units = {}, minutesToDeck = () => null } = {}) {
  const directory = createDirectory(files.map(config => ({ config })));
  let world = { ...emptyWorld(), places: initialPlaces(directory) };
  let clock = now;
  let ids = 0;
  const motions = new Map(directory.shipIds().map(id => [id, motion]));
  const altitudes = {};
  const lookups = fixtureLookups({ ...shipMembers(directory, (id) => motions.get(id)), minutesToDeck, unit: (id) => units[id] ?? null,
    track: (id) => (altitudes[id] === undefined ? null : { airborne: true, altFt: altitudes[id] }) });
  const ctx = () => ({ now: clock, nextId: (p) => `${p}${++ids}`, lookups });
  function run(input) {
    const out = apply(world, input, ctx());
    if (out.world) world = out.world;
    return out;
  }
  const kit = {
    directory, lookups, ctx,
    world: () => world,
    setWorld: (w) => { world = w; },
    now: () => clock,
    at: (ms) => { clock = ms; },
    fact: (id, name) => recordOf(world, id).facts[name],
    setMotion: (state, ship = directory.shipIds()[0]) => { motions.set(ship, state); },
    apply: run,
    as: (hat, subjectId, fact, kind, args = {}) => run({ source: 'controller', hat, sessionHats: [hat], subjectId, fact, kind, args,
      basedOnVersion: recordOf(world, subjectId).facts[fact].version }),
    event: (subjectId, fact, kind, args = {}) => run({ source: 'world', subjectId, fact, kind, args }),
    jet: (spec = {}) => run({ source: 'world', shipAircraft: { ship: directory.shipIds()[0], ...spec } }).item.cause.subjectId,
    jetNow: (id) => world.shipAircraft[id],
    fly(callsign, { airborne = true, rules = 'IFR', track = null, type = null, altFt } = {}) {
      const id = `f${++ids}`;
      const fl = newFlight({ id, callsign, rules, aircraft: { type }, init: { surface: { airborne } } });
      world = { ...world, flights: { ...world.flights, [id]: { ...fl, bindings: track === null ? {} : { track } } } };
      altitudes[id] = altFt;
      return id;
    },
    bind(id, track) {
      world = { ...world, flights: { ...world.flights, [id]: { ...world.flights[id], bindings: track === null ? {} : { track } } } };
    },
    hand(id, to) {
      const agreed = run({ source: 'world', subjectId: id, fact: 'control', kind: 'agree', args: { receiving: { position: to }, route: null, trigger: null } });
      if (agreed.refusal) throw new Error(JSON.stringify(agreed));
    },
    type(hat, subjectId, text) {
      const out = enterLine(world, { hat, sessionHats: [hat], subjectId, text, basedOn: null, anyHat: false }, ctx());
      if (out.world) world = out.world;
      return out;
    },
  };
  kit.asFlight = kit.as;
  return kit;
}
