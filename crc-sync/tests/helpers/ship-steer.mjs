// A steered carrier in a fake DCS: the measuring kit (ship-watch.mjs), the real steering over DCS's real coast, the real queue of
// orders, and ships that sail what they are told (fake-dcs-ships.js).
//   const k = steerKit({ steering, wind, at })   k.start() as watchKit's: a second call is a restart
//   sky, fly          a fake of aircraft and their pilot, the tankers' (tanker-kit.mjs) or the helicopter's (rescue-kit.mjs, which sets k.rescue) · k.onSecond, set by a test, moves what else there is
//   k.min(n, each?)   n minutes; `each(second)` before each one
//   k.sea             { ok: false }: her sea is unknown · k.dcs the fake · k.up.link · k.staffed the Positions somebody works
//   k.route()         the route she is on · k.her() where she is in the fake · k.off(name) NM of an escort from her station
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { watchKit, SHIP_UNIT } from './ship-watch.mjs';
import { steeredFile, SHIP, STEERING } from './ship-kit.mjs';
import { AREA, NOW, nmBetween } from '../ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createSteering } = require('../../src/flight-runtime/ships/steering/index.js');
const { createDcsOrders } = require('../../src/dcs-orders.js');
const { decodeGrid } = require('../../src/terrain-grid.js');
const { createFakeShips } = require('./fake-dcs-ships.js');
const { createLeftStanding } = require('../../src/flight-runtime/ships/deck/left-standing.js');
const { createDecks } = require('../../src/flight-runtime/ships/deck/index.js');

const GRID = decodeGrid(zlib.gunzipSync(fs.readFileSync(path.join(import.meta.dirname, '../../data/terrain/Syria-500m.terrain.gz'))), { theater: 'Syria' });
const MS = 0.514444;
const CARRIER = 'Carrier';

export function steerKit({ steering = {}, wind = { fromDegTrue: 245, speedMps: 4.5 }, at = { lat: 35.07, lon: 34.9, headingDeg: 90, kt: 10 }, answers = true, sky = null, fly = null, files = [steeredFile({ orders: true, ...steering })] } = {}) {
  const dcs = createFakeShips();
  const up = { link: true, answers };
  let orders;
  const steer = ({ k, env, directory, store, ships, lookupsFor }) => {
    const wallClock = { now: () => k.t.wall };
    const log = { info: () => {}, warn: (m, d) => k.logs.push(['warn', m, d]), error: (m, d) => k.logs.push(['error', m, d]) };
    orders = createDcsOrders({ evalLua: async (lua) => (up.answers ? dcs.evalLua(lua) ?? sky?.evalLua(lua) : new Promise(() => {})), linkUp: () => up.link, wallClock, log });
    k.orders = orders;
    const clock = { now: () => k.t.now };
    const steered = createSteering({ env, directory, store, ships, terrainStore: k.terrainStore, weather: () => k.weather, lookupsFor, orders, clock, wallClock, log, toMagnetic: (deg) => deg - 5,
      staffing: { staffed: (pos) => k.staffed.has(pos) }, areas: { get: (id) => (k.sea.ok ? { airspaceId: id, geometry: AREA.outlines[0], excludes: [] } : null), version: () => `${k.sea.ok}` } });
    k.tankers = fly ? fly({ k, directory, store, ships, steering: steered, lookupsFor, orders, clock, wallClock, log }) : null;
    k.decks = createDecks({ directory, store, ships, trackStore: k.trackStore, orders, clock, wallClock, helicoptersOn: (ship) => k.rescue?.onDeck(ship) ?? [] });
    k.leftStanding = createLeftStanding({ directory, store, ships, trackStore: k.trackStore, lookupsFor, staffed: (pos) => k.staffed.has(pos), orders, clock, wallClock, log });
    return steered;
  };
  const k = watchKit({ files, steer, now: NOW, wall: NOW });
  Object.assign(k, { dcs, up, sea: { ok: true }, staffed: new Set(['CV_BRIDGE']), hasShip: false });
  k.terrainStore.grid = GRID;
  k.weather = { wind: { ...wind, turbulenceMps: 0 }, aloft: { at2000: wind, at8000: wind } };
  dcs.add(CARRIER, at);
  const units = [[SHIP_UNIT, CARRIER], ...Object.values(STEERING.escorts).map((name, i) => [SHIP_UNIT + 1 + i, name])];
  const seen = (s) => ({ lat: s.lat, lon: s.lon, headingDeg: s.headingDeg, courseDeg: s.headingDeg, kt: s.kt, altM: 0 });
  const put = () => {
    for (const [id, name] of units) {
      const s = dcs.ships.get(name);
      if (s) k.put(id, seen(s), { category: 4, type: name === CARRIER ? 'CVN_72' : 'TICONDEROG', name, group: id });
    }
  };
  /** Seconds pass; between two the answers of DCS arrive. */
  k.sec = async (n, each = () => {}) => {
    for (let i = 0; i < n; i++) {
      dcs.step();
      k.run(1, () => { each(i); put(); k.onSecond?.(); orders.tick(); });
      await new Promise(setImmediate);
    }
    return k;
  };
  k.min = (n, each) => k.sec(Math.round(n * 60), each);
  k.route = () => k.steering.routeOf(SHIP);
  k.her = () => dcs.ships.get(CARRIER);
  k.escort = (id) => k.ships.escortsOf(SHIP).find(e => e.id === id);
  k.off = (id) => { const e = k.escort(id); return nmBetween(k.steering.stationsOf(SHIP).get(e.unit), e.at); };
  k.bridge = (fact, kind, args) => k.as('CV_BRIDGE', SHIP, fact, kind, args);
  return k;
}
export { SHIP, NOW, CARRIER, STEERING, MS };
