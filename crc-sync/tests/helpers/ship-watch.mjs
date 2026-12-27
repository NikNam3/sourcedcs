// The measuring runtime on the real flight store, with a DCS picture the test writes (src/flight-runtime/ships/).
//   const k = watchKit()      k.start() builds the store and the measuring over the same files: a second call is a restart
//   k.put(id, jet, more)      a unit in the picture: a jet of ship-sea.mjs's · k.gone(id) · k.link(false) an empty picture
//   k.run(seconds, each?)     so many ticks; `each(i)` before each one moves things
//   steer     (parts) => the steering of ship-steer.mjs, ticked after the measuring
//   k.ship                    where she is (ship-sea.mjs shipAt) · k.jets() the ACTIVE ship aircraft · k.jetOf(unit)
import { createRequire } from 'node:module';
import { storeKit } from './flight-store-kit.mjs';
import { fixtureLookups } from './flight-lookups.mjs';
import { carrierFile, shipMembers, shipFeed, SHIP } from './ship-kit.mjs';
import { shipAt } from './ship-sea.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../../src/facility/directory.js');
const { createShips } = require('../../src/flight-runtime/ships/index.js');
const { createDeckUnits } = require('../../src/flight-runtime/ships/deck/units.js');
const { createShipAircraftFeed } = require('../../src/flight-runtime/world-feed/ship-aircraft.js');

const MS = 0.514444;
export const SHIP_UNIT = 2453;
export const WEATHER = { wind: { fromDegTrue: 0, speedMps: 5, turbulenceMps: 0 }, aloft: { at2000: { fromDegTrue: 0, speedMps: 5 }, at8000: { fromDegTrue: 0, speedMps: 5 } } };

export function watchKit({ files = [carrierFile()], stations, steer, now, wall } = {}) {
  const directory = createDirectory(files.map(config => ({ config })));
  const s = storeKit({ directory, now, wall });
  const units = new Map();
  let clears = 0;
  let isUp = true;
  const trackStore = { get clears() { return clears; }, getAll: () => (isUp ? [...units.values()] : []), get: (id) => units.get(Number(id)) ?? null, ageMs: (id) => (units.has(id) ? 0 : null) };
  const grid = { grid: null };
  const k = { directory, trackStore, stateDir: s.dir, t: s.t, logs: s.logs, units, ship: shipAt({ headingDeg: 9, kt: 17 }), weather: WEATHER, terrainStore: grid, SHIP, hasShip: true };
  k.track = (id, p, more = {}) => ({ id, category: 1, coalition: 3, type: 'FA-18C_hornet', name: `u${id}`, lat: p.lat, lon: p.lon, alt: Math.round(p.altM ?? 0),
    heading: p.headingDeg ?? p.courseDeg, course: p.courseDeg, groundSpeed: p.kt === null ? null : p.kt * MS, verticalSpeed: p.climbMs ?? 0, group: null, ...more });
  k.put = (id, p, more) => { units.set(id, k.track(id, p, more)); };
  k.putShip = (id, p, more) => k.put(id, p, { category: 4, type: 'CVN_72', group: 1299, ...more });
  k.gone = (id) => { units.delete(id); };
  k.link = (on) => { isUp = on; };
  k.clear = () => { clears++; };
  k.start = () => {
    let ships = null, deckUnits = null;
    const members = { ...shipMembers(directory, () => null), shipMotion: (id) => ships.motionOf(id), deckUnits: (id) => deckUnits.deckUnitsOf(id), shipPosition: (id) => ships.positionOf(id), finalBearing: (id) => ships.finalBearingOf(id), minutesToDeck: (ship, id) => k.tankers?.minutesToDeck(ship, id) ?? null, shipTankers: (ship) => k.tankers?.viewOf(ship) ?? null, unit: (id) => ({ callsign: `Dagger${id}`, type: null, group: null }) };
    const lookupsFor = () => fixtureLookups(members);
    k.store = s.make({ lookupsFor });
    ships = createShips({ directory, store: k.store, trackStore, terrainStore: grid, weather: () => k.weather, observationAt: (at) => ({ at }), convergenceAt: () => 0, toMagnetic: (deg) => deg - 5,
      wallClock: { now: () => s.t.wall }, log: { warn: (m, d) => s.logs.push(['warn', m, d]) }, stationsOf: stations ?? ((ship) => k.steering?.stationsOf(ship) ?? null), comingFinal: (ship) => k.steering?.comingFinal(ship) ?? null });
    k.ships = ships;
    deckUnits = createDeckUnits({ ships, store: k.store, directory, towedOf: (ship) => k.decks?.towedOf(ship) ?? {}, lostOf: (ship) => k.decks?.lostOf(ship) ?? [], helicoptersOn: (ship) => k.rescue?.onDeck(ship) ?? [] });
    Object.assign(k, { deckUnits, lookupsFor });
    k.steering = steer ? steer({ k, env: s.env, directory, store: k.store, ships, lookupsFor }) : null;
    k.world = shipFeed(k.store, members, s.t, { warn: (m, d) => s.logs.push(['warn', m, d]) });
    k.feed = createShipAircraftFeed({ store: k.store, codes: s.codeAllocator, lookupsFor, wallClock: { now: () => s.t.wall }, log: { warn: () => {} } });
    return k;
  };
  k.run = (seconds, each = () => {}) => {
    for (let i = 0; i < seconds; i++) {
      s.t.wall += 1000;
      s.t.now += 1000;
      each(i);
      if (k.hasShip) k.putShip(SHIP_UNIT, k.ship);
      k.ships.tick();
      k.deckUnits.note();
      k.steering?.tick();
      k.tankers?.tick();
      k.rescue?.tick();
      k.world.tick();
      k.decks?.tick();
      k.feed.tick();
    }
    return k;
  };
  k.fact = (name, id = SHIP) => k.store.world().places[id].facts[name];
  k.jets = () => Object.values(k.store.world().shipAircraft).filter(a => a.life.state === 'ACTIVE');
  k.jetOf = (unit) => k.jets().find(a => a.unit === unit) ?? null;
  k.last = (unit) => Object.values(k.store.world().shipAircraft).filter(a => a.unit === unit).at(-1);
  k.ok = (input) => { const out = k.store.apply(input); if (!out.ok) throw new Error(JSON.stringify(out.refusal)); return out.item; };
  k.as = (hat, subjectId, fact, kind, args = {}) => {
    const w = k.store.world();
    return k.ok({ source: 'controller', hat, sessionHats: [hat], subjectId, fact, kind, args, basedOnVersion: (w.places[subjectId] ?? w.shipAircraft[subjectId] ?? w.flights[subjectId]).facts[fact].version });
  };
  k.type = (hat, subjectId, text) => { const out = k.store.enter({ hat, sessionHats: [hat], subjectId, text, basedOn: null, anyHat: true }); if (!out.ok) throw new Error(JSON.stringify(out.refusal)); };
  return k;
}
