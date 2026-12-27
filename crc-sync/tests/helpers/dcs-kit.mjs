// The traffic's fleet with DCS beside it: centers-kit.mjs's runtime, the real src/traffic/ files, and helpers/fake-dcs-aircraft.js
// for DCS. The DCS map is 31 to 37 east, 25 to 45 north. Everything is one second a step: DCS moves and reports, then the fleet.
import path from 'node:path';
import { createRequire } from 'node:module';
import { centersKit } from './centers-kit.mjs';

const require = createRequire(import.meta.url);
const { createFleet } = require('../../src/traffic/fleet.js');
const { createFleetFile } = require('../../src/traffic/fleet-file.js');
const { createDcsAircraft } = require('../../src/traffic/dcs-aircraft.js');
const { createDcsOrders } = require('../../src/dcs-orders.js');
const { createDcsPilot } = require('../../src/traffic/dcs-pilot.js');
const { createAutomation } = require('../../src/automation/index.js');
const { insideCentersOf } = require('../../src/traffic/edge.js');
const { haversineM } = require('../../src/geo.js');
const { STILL } = require('../../src/wind.js');
const { createFakeAircraft } = require('./fake-dcs-aircraft.js');

export const WEST = 'CTR_WEST';
export const MAP_WEST = 31;
export const MAP_EAST = 37;
const FT = 0.3048;
export const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / 1852;

/** @param {{ dcs?, wind?, automatic?, ...centersKit }} options `dcs`: the fake of a kit before, a crc-sync restart; `automatic`: with the automatic Center */
export function dcsKit({ wind = STILL, dcs = createFakeAircraft({ wind }), automatic = false, ...options } = {}) {
  const k = centersKit(options);
  // `answers`: 'yes', 'no' (a refused spawn), 'never', 'lies' (says ok, nothing appears); `reports`: whether DCS's stream runs
  const link = { up: true, answers: 'yes', reports: true };
  const evalLua = (lua) => {
    if (link.answers === 'never') return new Promise(() => {});
    if (link.answers === 'no' && lua.startsWith('-- traffic spawn')) return Promise.resolve({ ok: false, why: 'no such type' });
    if (link.answers === 'lies') return Promise.resolve({ ok: true });
    return Promise.resolve(dcs.evalLua(lua));
  };
  const onMap = ({ lat, lon }) => Math.min((lon - MAP_WEST) * 60 * Math.cos(lat * Math.PI / 180), (MAP_EAST - lon) * 60 * Math.cos(lat * Math.PI / 180), (lat - 25) * 60, (45 - lat) * 60);
  const sky = { isKnown: true }; // whether crc-sync knows the mission's airspace and points
  const geometry = { ready: () => sky.isKnown, pointOf: k.pointOf, magVarAt: () => 0, convergenceAt: () => 0, pressureAltFt: (altM) => altM / FT,
    altMFor: (levelFt) => levelFt * FT, windOver: () => wind, insideCenters: insideCentersOf(k.flight.lookupsFor.areas), insideMapNm: onMap };
  const linkUp = () => link.up;
  const orders = createDcsOrders({ evalLua, linkUp, wallClock: k.wallClock, log: k.log });
  const ours = createDcsAircraft({ prefix: 'CRC', orders, linkUp, wallClock: k.wallClock });
  const steers = createDcsPilot({ dcs: ours, linkUp, geometry, wallClock: k.wallClock, log: k.log });
  const pilot = { ...steers, missionLoaded() { orders.missionLoaded(); steers.missionLoaded(); } }; // as app/feed-handlers.js does
  const fleet = createFleet({ store: k.flight.store, trackStore: k.trackStore, file: createFleetFile({ env: k.env, log: k.log }), clock: k.clock, geometry, dcs: pilot, log: k.log });
  const automation = automatic && createAutomation({ whoWorks: k.whoWorks, commands: k.flight.commands, lookupsFor: k.flight.lookupsFor, store: k.flight.store,
    pointOf: k.pointOf, areas: k.flight.lookupsFor.areas, lostS: fleet.lostS, clock: k.clock, log: k.log });

  /** A strip at `pos` over `route` and its aircraft. */
  function fly({ callsign = 'TEST1', pos = WEST, route = ['MIDAA', 'EASTA', 'OUTER'], at = { lat: 35, lon: 30.5 }, hdg = 90, level = 350 } = {}) {
    const out = k.flight.commands.create({ hat: pos, sessionHats: [pos], callsign, rules: 'IFR', airborne: true, aircraft: { type: 'A320' } });
    if (!out.ok) throw new Error(JSON.stringify(out.refusal));
    for (const text of [`C VIA ${route.join(' ')}`, String(level)]) k.type(pos, out.flightId, text);
    fleet.add({ id: callsign, flightId: out.flightId, cruiseKt: 450, ...at, levelFt: level * 100, hdg, kt: 450, dcsType: 'A_320', paint: 'Clean', fuelKg: 19000 });
    return out.flightId;
  }

  const toStream = (a) => ({ id: a.id, name: a.name, callsign: a.name, coalition: 1, type: a.type, lat: a.lat, lon: a.lon, alt: Math.round(a.alt), heading: a.heading,
    course: a.course, groundSpeed: a.groundSpeed ?? a.speed, verticalSpeed: 0, player: null, category: 1, group: a.id, numberInGroup: 1 });

  async function second() {
    k.t.now += 1000;
    k.t.wall += 1000;
    for (const a of dcs.step(1)) if (link.up && link.reports) { const u = toStream(a); if (!ours.takes(u)) k.trackStore.update(u); }
    orders.tick();
    fleet.tick();
    k.flight.feed.tick();
    if (automation) automation.tick();
    await new Promise(setImmediate); // the Evals' answers
  }

  const trackOf = (callsign = 'TEST1') => k.trackStore.get(`sim:${callsign}`);

  /**
   * `s` seconds pass, or fewer: until `done()` holds. Each of them has at most one target an aircraft, never one of DCS's own, and it
   * went on from where it was: no jump in place, level or speed (`jumps` allows them). @returns whether it held
   */
  async function run(s, done = () => false, { jumps = false } = {}) {
    for (let i = 0; i < s; i++) {
      const before = new Map(k.trackStore.getAll().map(t => [t.id, t]));
      await second();
      for (const t of k.trackStore.getAll()) {
        if (!String(t.id).startsWith('sim:') || t.simulated !== true) throw new Error(`a target of DCS's own: ${t.id}`);
        const was = before.get(t.id);
        if (!was || jumps) continue;
        const [far, high] = [nm(was, t), Math.abs(was.alt - t.alt) / FT];
        const faster = Math.abs(was.groundSpeed - t.groundSpeed);
        if (far > 0.45 || high > 60 || faster > 8) throw new Error(`${t.id} jumped ${far} NM, ${high} ft, ${faster} m/s at ${t.lon}`);
      }
      if (done()) return true;
    }
    return false;
  }

  return { ...k, dcs, link, sky, ours, pilot, fleet, fly, run, trackOf, file: path.join(k.dir, 'traffic-flights.json'),
    inDcs: (callsign = 'TEST1') => dcs.aircraft.has(`CRC-${callsign}`),
    orders: (what) => dcs.asked.filter(([w]) => w === what).length };
}
