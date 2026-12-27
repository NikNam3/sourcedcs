// The traffic over the invented Centers of centers-kit.mjs: the points its routes are drawn from, numbers that are random but the
// same on every run, and `trafficKit()`, the app's own wiring (src/app/traffic-wiring.js) on the kit's runtime. All of it
// crosses C_MID: in and out over its west, east and north edge, a fix outside in the Centers around it.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { centersKit, centerAt, sectorAt } from './centers-kit.mjs';

const require = createRequire(import.meta.url);
const { createTrafficWiring } = require('../../src/app/traffic-wiring.js');

export const INSIDE = 'C_MID';

const edge = (name, lat, lon, entry, exit) => ({ name, lat, lon, boundary: true, entry, exit });
const plain = (name, lat, lon) => ({ name, lat, lon, boundary: false, entry: null, exit: null });
/** Eastbound odd, westbound even, over the north edge as it comes. */
export const TRAFFIC_POINTS = Object.freeze([
  edge('WEDGA', 32, 30, 'ODD', 'EVEN'), edge('WEDGB', 34, 30, 'ODD', 'EVEN'), edge('WEDGC', 35.5, 30, 'ODD', 'EVEN'),
  edge('EEDGA', 32, 34, 'EVEN', 'ODD'), edge('EEDGB', 34, 34, 'EVEN', 'ODD'), edge('EEDGC', 35.5, 34, 'EVEN', 'ODD'),
  edge('NEDGA', 37, 31, 'ANY', 'ANY'), edge('NEDGB', 37, 33, 'ANY', 'ANY'),
  plain('MIDPA', 32.5, 31.3), plain('MIDPB', 33.8, 32), plain('MIDPC', 35, 31.5), plain('MIDPD', 35.2, 32.8), plain('MIDPE', 32.7, 32.9),
  plain('WESTP', 32.3, 27.5), plain('WESTQ', 35, 27.8), plain('EASTP', 32.4, 36.4), plain('EASTQ', 35.1, 36.2),
  plain('NORTP', 38.6, 30), plain('NORTQ', 38.5, 34),
].map(p => Object.freeze(p)));

/** The routes over the three sectors of C_ACC: in and out over the outer edges west and east of it, or by the Centers north of it. */
export const SECTOR_POINTS = Object.freeze([
  edge('SWEDG', 27, 26, 'ODD', 'EVEN'), edge('SWEDH', 28.5, 26, 'ODD', 'EVEN'), edge('SEEDG', 27, 38, 'EVEN', 'ODD'), edge('SEEDH', 25.5, 38, 'EVEN', 'ODD'),
  edge('SNEDA', 30, 28, 'ANY', 'ANY'), edge('SNEDB', 30, 36, 'ANY', 'ANY'),
  plain('SECPA', 27, 28.5), plain('SECPB', 26.5, 32), plain('SECPC', 27.5, 35), plain('NOUTA', 32, 28), plain('NOUTB', 32, 36),
].map(p => Object.freeze(p)));

/** lookupsFor.areas.areaAt over the invented Centers and the three sectors. */
export const sectorsOwnersAt = (point) => {
  const pos = sectorAt(point);
  return pos === null ? ownersAt(point) : [{ facilityId: 'C_ACC', ownerPositionIds: [pos] }];
};

/** lookupsFor.areas.areaAt over the invented Centers. */
export function ownersAt(point) {
  const pos = centerAt(point);
  return pos === null ? [] : [{ facilityId: pos.replace('CTR_', 'C_'), ownerPositionIds: [pos] }];
}

/** Random numbers in [0, 1), the same row for the same `seed` (mulberry32). */
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** The kit with the traffic running, over C_MID or with `sectors` over C_ACC; `made(id)` is told of every new flight the moment it is made. */
export function trafficKit({ flights = 6, seed = 1, made = () => {}, ...options } = {}) {
  const k = centersKit({ points: options.sectors ? SECTOR_POINTS : TRAFFIC_POINTS, ...options });
  fs.writeFileSync(path.join(k.dir, 'traffic.json'), JSON.stringify({ flights, inside: options.sectors ? 'C_ACC' : INSIDE }));
  const traffic = createTrafficWiring({ env: k.env, flight: k.flight, trackStore: k.trackStore, airspaces: { state: () => 'OK' },
    publishedPoints: { all: () => k.published.points }, theaterContext: { variationAt: () => 0, convergenceAt: () => 0, entry: () => null },
    grpcClient: {}, dcsOrders: null, weather: () => null, pressureAltFt: (altM) => altM / 0.3048, missionClock: k.clock, wallClock: k.wallClock, signOnGraceMs: 15_000, random: seeded(seed), log: k.log });
  const active = () => Object.values(k.flight.store.world().flights).filter(f => f.life.state === 'ACTIVE');
  const known = new Set(active().map(f => f.id));

  /** `s` seconds pass, or fewer: until `done()` holds. @returns {boolean} whether it held */
  function run(s, done = () => false) {
    for (let i = 0; i < s; i++) {
      k.t.now += 1000;
      k.t.wall += 1000;
      const [fleet, automation, spawner] = traffic.tickers;
      fleet.tick();
      k.flight.feed.tick();
      automation.tick();
      spawner.tick();
      for (const f of active()) if (!known.has(f.id)) { known.add(f.id); made(f.id); }
      if (done()) return true;
    }
    return false;
  }
  return { ...k, traffic, active, run };
}
