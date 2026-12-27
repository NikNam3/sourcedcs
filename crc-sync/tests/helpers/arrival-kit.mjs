// Arrivals to an invented field inside CTR_MID, with the app's own wiring (src/app/traffic-wiring.js) and the fake DCS that lands them:
// runway 05/23 of QQQQ (invented-approach.mjs), its Positions QAP and QLC. One second a step: DCS, the fleet, the world feed.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { centersKit } from './centers-kit.mjs';
import { inventedField } from './invented-approach.mjs';
import { SYRIA } from './dcs-tm.mjs';

const require = createRequire(import.meta.url);
const { createTrafficWiring } = require('../../src/app/traffic-wiring.js');
const { createDcsOrders } = require('../../src/dcs-orders.js');
const { procedureFrom } = require('../../src/flight/approach-procedure.js');
const { projectPos, haversineM } = require('../../src/geo.js');
const { createFakeAircraft } = require('./fake-dcs-aircraft.js');

const FT = 0.3048;
export const [END, MID, TOWER] = ['QQQQ/23', 'CTR_MID', 'QLC'];
const RUNWAY_M = 3000;
export const { chart, geometry: runwayEnd, courseTrue } = inventedField({ at: { lat: 35.8, lon: 32.5 } });
const place = (from, deg, m) => { const [lat, lon] = projectPos(from.lat, from.lon, deg, m); return { lat, lon }; };
export const threshold = runwayEnd.threshold;
/** A place `nm` before the threshold on the final course. */
export const onFinal = (nm) => place(threshold, courseTrue + 180, nm * 1852);
export const nmTo = (t) => haversineM(t.lat, t.lon, threshold.lat, threshold.lon) / 1852;

const each = (positions, v) => Object.fromEntries(positions.map(p => [p, v]));
function fieldFile() {
  const positions = ['QAP', 'QLC'];
  const end = (at, headingTrue) => ({ threshold: at, headingTrue, fafNm: null, approaches: ['TAC', 'ILS'] });
  return { config: { facility: 'QFIELD', displayOrder: 9, positions, positionRoles: { QAP: 'AP', QLC: 'LC' }, sections: each(positions, ['inbound', 'outbound']),
    create: ['QAP'], file: [], transfers: [], outbound: {}, inbound: {}, consolidation: {}, positionClasses: each(positions, 'CIVIL_ATC'),
    positionLetters: { QAP: 'Q', QLC: 'R' }, positionRadars: each(positions, []), frequencyOwners: [], positionServices: each(positions, []), planFields: [],
    fields: { QQQQ: { towered: true, positions, surface: { movementArea: 'QLC', runways: 'QLC' },
      runways: [{ id: '05/23', widthFt: 148, ends: { 23: end(threshold, courseTrue), '05': end(place(threshold, courseTrue, RUNWAY_M), courseTrue - 180) } }] } } } };
}

/** The same charts from the other side, to 05. */
const OTHER = inventedField({ at: place(threshold, courseTrue, RUNWAY_M), courseTrue: courseTrue - 180 });
const CHARTS = { [END]: { chart, geometry: runwayEnd }, 'QQQQ/05': OTHER };
const procedureOf = (type, end) => (CHARTS[end] && type !== 'RNAV' ? procedureFrom(CHARTS[end].chart, CHARTS[end].geometry, { end, type }) : null);

/** @param {{ dcs?, dir?, now?, wall? }} [options] those of a kit before: a crc-sync restart */
export function arrivalKit({ dcs = createFakeAircraft({ landAt: place(threshold, courseTrue, 300) }), ...options } = {}) {
  const k = centersKit({ fields: [fieldFile()], procedureOf, ...options });
  fs.writeFileSync(path.join(k.dir, 'traffic.json'), JSON.stringify({ flights: 0, inside: 'C_MID', dcsGroups: 'CRC' }));
  k.mission.current = { airports: [{ ...place(threshold, courseTrue, RUNWAY_M / 2), elev: 100 * FT, name: 'Invented', icao: 'QQQQ' }], waypoints: [] };
  const link = { up: true, isDeafToLanding: false };
  const evalLua = async (lua) => (link.isDeafToLanding && lua.startsWith('-- traffic land') ? { ok: false, why: 'not a field of its side' } : dcs.evalLua(lua));
  const dcsOrders = createDcsOrders({ evalLua, linkUp: () => link.up, wallClock: k.wallClock, log: k.log });
  const traffic = createTrafficWiring({ env: k.env, flight: k.flight, trackStore: k.trackStore, airspaces: { state: () => 'OK' }, procedureOf,
    publishedPoints: { all: () => k.published.points }, theaterContext: { variationAt: () => 4, convergenceAt: () => 0, entry: () => SYRIA }, missionData: () => k.mission.current,
    grpcClient: { get linkState() { return link.up ? 'connected' : 'down'; }, }, dcsOrders,
    weather: () => null, pressureAltFt: (altM) => altM / FT, missionClock: k.clock, wallClock: k.wallClock, signOnGraceMs: 15_000, log: k.log });
  const others = new Map(); // what else is on the ground: id -> a unit

  /** A C-17 `nm` out on the final course at `levelFt`, its strip with CTR_MID. */
  function arrive({ callsign = 'RCH412', nm = 16, levelFt = 4000, field = 'QQQQ', dcsType = 'C-17A', from = onFinal(nm) } = {}) {
    const flight = { callsign, type: 'C17', military: true, level: levelFt / 100, cruiseKt: 220, dcsType, paint: 'usaf standard', fuelKg: 40000 };
    const id = traffic.makeFlight(MID, flight, { fixes: ['MIDAA'], start: from, hdg: courseTrue, field });
    if (id === null) throw new Error(JSON.stringify(k.logs));
    k.type(MID, id, `H${String(Math.round(courseTrue - 4)).padStart(3, '0')}`);
    return id;
  }

  async function second() {
    k.t.now += 1000;
    k.t.wall += 1000;
    for (const a of dcs.step(1)) {
      if (!link.up) continue;
      const unit = { id: a.id, name: a.name, callsign: a.name, coalition: 3, type: a.type, lat: a.lat, lon: a.lon, alt: a.alt, heading: a.heading, course: a.course,
        groundSpeed: a.groundSpeed, verticalSpeed: 0, player: null, category: 1, group: a.id, numberInGroup: 1 };
      if (!traffic.takesUnit(unit)) k.trackStore.update(unit);
    }
    for (const o of others.values()) k.trackStore.update(o);
    dcsOrders.tick();
    traffic.tickers[0].tick();
    k.flight.feed.tick();
    await new Promise(setImmediate);
  }
  async function run(s, done = () => false) {
    for (let i = 0; i < s; i++) { await second(); if (done()) return true; }
    return false;
  }
  const trackOf = (id) => k.trackStore.get(`sim:${id}`);
  const kept = () => JSON.parse(fs.readFileSync(path.join(k.dir, 'traffic-flights.json'), 'utf8')).aircraft;
  return { ...k, dcs, link, traffic, arrive, run, trackOf, kept,
    stepOf: (id) => { traffic.stop(); return kept().find(a => a.id === id)?.step.name ?? null; },
    /** Something else, `m` down the runway from its beginning. */
    put: (id, m, { kt = 0, besideM = 0, player = null, category = 3 } = {}) => others.set(id, { id, callsign: 'OTHER', type: 'TRUCK', coalition: 1, ...place(place(threshold, courseTrue, m), courseTrue + 90, besideM),
      alt: 100 * FT, heading: courseTrue, course: courseTrue, groundSpeed: kt * 0.514444, player, category }),
    take: (id) => { others.delete(id); k.trackStore.remove(id); },
    asked: (what) => dcs.asked.filter(([w]) => w === what).length,
    lateral: (id) => k.record(id).facts.lateral.state, surface: (id) => k.record(id).facts.surface };
}
