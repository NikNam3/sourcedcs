// The ship of the carrier tests: a world with the places of the test facility files, the fixture Lookups with the
// directory's ships in them, and the engine's own apply. Nothing here knows a rule.
//   shipKit({ files, motion, now }) -> kit
//     files    facility fixtures (tests/fixtures/facility-s2), default the carrier alone
//     motion   what shipMotion answers: a state's name, or null (nothing known)
//     world()  the world now · fact(placeId, name) a fact · now() the clock · at(ms) sets it
//     as(hat, placeId, fact, kind, args) a controller's entry, by the version of now
//     event(placeId, fact, kind, args)   a world input
//   Both answer `{ item }` or `{ refusal, detail? … }`, and keep the new world.
// shipMembers() and shipFeed() put a ship into the store kit and the wire kit.
// twoShips() is the carrier's file and a second one, CVN71, whose Positions end in _71.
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
const { createWorldFeed } = require('../../src/flight-runtime/world-feed/ticker.js');

export const SHIP = 'CVN72';
export const cat = (n, ship = SHIP) => `${ship}/CAT${n}`;

export const carrierFile = () => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures/facility-s2/efsp-facility-carrier.json'), 'utf8'));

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
  shipIds: directory.shipIds, catapultsOf: directory.catapultsOf, isClearOfLandingArea: directory.isClearOfLandingArea,
  shipMotion: (id) => (motionOf(id) ? { state: motionOf(id) } : null),
});

/** The real world feed over `store`, with no tracks and no airspace; `t` is the store kit's clock. */
export const shipFeed = (store, members, t, log) => createWorldFeed({ store, trackStore: { getAll: () => [], get: () => null, clears: 0 },
  trackView: { trackOf: () => null, forget: () => {} }, tracker: trackerOf({}, () => t.wall), lookupsFor: () => fixtureLookups(members),
  airspaces: { state: () => 'NONE', all: () => [] }, clock: { now: () => t.now }, wallClock: { now: () => t.wall }, log });

export function shipKit({ files = [carrierFile()], motion = 'STEADY', now = 0 } = {}) {
  const directory = createDirectory(files.map(config => ({ config })));
  let world = { ...emptyWorld(), places: initialPlaces(directory) };
  let clock = now;
  let ids = 0;
  const motions = new Map(directory.shipIds().map(id => [id, motion]));
  const lookups = fixtureLookups(shipMembers(directory, (id) => motions.get(id)));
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
    fact: (id, name) => world.places[id].facts[name],
    setMotion: (state, ship = directory.shipIds()[0]) => { motions.set(ship, state); },
    apply: run,
    as: (hat, subjectId, fact, kind, args = {}) => run({ source: 'controller', hat, sessionHats: [hat], subjectId, fact, kind, args,
      basedOnVersion: world.places[subjectId].facts[fact].version }),
    event: (subjectId, fact, kind, args = {}) => run({ source: 'world', subjectId, fact, kind, args }),
  };
  return kit;
}
