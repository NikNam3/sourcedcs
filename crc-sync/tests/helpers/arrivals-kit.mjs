// Arrivals by themselves over the invented Centers, for any number of invented fields: the app's own wiring (src/app/traffic-wiring.js)
// with every one of its tickers and the fake DCS that lands them. Two fields: QQQQ in CTR_MID, RRRR in CTR_EAST, each with a runway 05/23,
// an approach (QAP, RAP) with its airspace below 14,000 ft and a tower (QLC, RLC), and charts to both ends.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { centersKit } from './centers-kit.mjs';
import { inventedField } from './invented-approach.mjs';
import { TRAFFIC_POINTS, seeded } from './traffic-kit.mjs';
import { SYRIA } from './dcs-tm.mjs';

const require = createRequire(import.meta.url);
const { createTrafficWiring } = require('../../src/app/traffic-wiring.js');
const { createDcsOrders } = require('../../src/dcs-orders.js');
const { procedureFrom } = require('../../src/flight/approach-procedure.js');
const { projectPos, haversineM } = require('../../src/geo.js');
const { networkOf } = require('../../src/ground/network.js');
const { runwayLayout } = require('../../src/alerts/runway-layout.js');
const { createFakeAircraft } = require('./fake-dcs-aircraft.js');

const FT = 0.3048;
const COURSE = 233;
const RUNWAY_M = 3000;
const place = (from, deg, m) => { const [lat, lon] = projectPos(from.lat, from.lon, deg, m); return { lat, lon }; };
const renamed = (chart, letters) => JSON.parse(JSON.stringify(chart).replaceAll('"QQ', `"${letters}`));

/** A field of the letter `x` (Q: QQQQ, QAP, QLC). */
function fieldAt(x, center, at, hasGround = false) {
  const [icao, ap, lc] = [x.repeat(4), `${x}AP`, `${x}LC`];
  const other = place(at, COURSE, RUNWAY_M);
  const [to23, to05] = [inventedField({ at, courseTrue: COURSE }), inventedField({ at: other, courseTrue: COURSE - 180 })];
  const charts = { [`${icao}/23`]: { ...to23, chart: renamed(to23.chart, `${x}A`) }, [`${icao}/05`]: { ...to05, chart: renamed(to05.chart, `${x}B`) } };
  const [gc, cd] = [`${x}GC`, `${x}CD`];
  const more = hasGround ? { [gc]: 'GC', [cd]: 'CD' } : {};
  const positions = [ap, lc, ...Object.keys(more)];
  const out = [[cd, gc], [gc, lc]].map(([from, to]) => ({ from, to, flow: 'outbound' }));
  const each = (v) => Object.fromEntries(positions.map(p => [p, v]));
  const end = (threshold, headingTrue) => ({ threshold, headingTrue, fafNm: null, approaches: ['TAC', 'ILS'] });
  const file = { config: { facility: `${x}FIELD`, displayOrder: 9, positions, positionRoles: { [ap]: 'AP', [lc]: 'LC', ...more }, sections: each(['inbound', 'outbound']),
    create: [ap], file: [], transfers: [{ from: ap, to: lc, flow: 'arrival', controlAt: 'CHECK_IN', frequency: 'contact' },
      ...(hasGround ? [...out, { from: lc, to: ap, flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true }] : [])], outbound: { [ap]: { released: true, frequency: 'contact' } }, inbound: { [ap]: { controlAt: 'CHECK_IN' } },
    consolidation: { ...(hasGround ? { [cd]: [gc, lc, ap], [gc]: [lc, ap] } : {}), [lc]: [ap] }, positionClasses: each('CIVIL_ATC'), positionLetters: { [ap]: x, [lc]: `${x}T`, ...(hasGround ? { [gc]: `${x}G`, [cd]: `${x}D` } : {}) }, positionRadars: each([]), frequencyOwners: [], positionServices: each([]), planFields: hasGround ? [icao] : [],
    fields: { [icao]: { towered: true, positions, surface: { movementArea: hasGround ? gc : lc, runways: lc },
      runways: [{ id: '05/23', widthFt: 148, ends: { 23: end(at, COURSE), '05': end(other, COURSE - 180) } }] } } } };
  return { icao, ap, lc, ...(hasGround ? { gc, cd } : {}), at, middle: place(at, COURSE, RUNWAY_M / 2), charts, file, center };
}
export const FIELDS = [fieldAt('Q', 'CTR_MID', { lat: 34, lon: 32.3 }), fieldAt('R', 'CTR_EAST', { lat: 34, lon: 36 })];
/** QQQQ again, with a ground control and a clearance delivery (QGC, QCD) and its taxiways: A along the runway, B at 23, C in the middle, D at 05,
 *  and five parking places off A. */
export const GROUND_FIELD = fieldAt('Q', 'CTR_MID', FIELDS[0].at, true);
const beside = (alongM, asideM) => { const p = place(place(GROUND_FIELD.at, COURSE, alongM), COURSE + 90, asideM); return [p.lat, p.lon]; };
const STANDS = [500, 700, 900, 1100, 1300];
export const TAXIWAYS = { field: 'QQQQ', source: 'invented',
  nodes: [beside(30, 0), beside(30, 200), beside(1500, 0), beside(1500, 200), beside(2970, 0), beside(2970, 200), ...STANDS.map(m => beside(m, 200)), ...STANDS.map(m => beside(m, 300))],
  ways: [{ name: 'A', at: [1, 6, 7, 8, 9, 10, 3, 5] }, { name: 'B', at: [0, 1] }, { name: 'C', at: [2, 3] }, { name: 'D', at: [4, 5] }, ...STANDS.map((_, i) => ({ name: null, at: [6 + i, 11 + i] }))],
  spots: STANDS.map((m, i) => { const [lat, lon] = beside(m, 300); return { id: i + 1, name: String(i + 1), lat, lon, widthM: 70, lengthM: 70 }; }) };
export const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / 1852;
const nearest = (p) => FIELDS.reduce((best, f) => (nm(p, f.at) < nm(p, best.at) ? f : best));

const startPoints = FIELDS.flatMap(f => Object.values(f.charts)).flatMap(({ chart }) => [...chart.starts, chart.missed])
  .map(({ fix, lat, lon }) => ({ name: fix, lat, lon, boundary: false, entry: null, exit: null }));

const ALL = FIELDS;
const invented = (directory) => { const net = networkOf(TAXIWAYS, runwayLayout('QQQQ', directory.fieldLayout('QQQQ'))); return { of: (field) => (field === 'QQQQ' ? net : null), fields: () => ['QQQQ'] }; };

/**
 * @param {{ perHour?: Record<string, number>, inUse?: string, seed?, stepS?, without?: string[] }} [options] `perHour` by field, `inUse` the end in use at every field,
 *   `without` fields that have no chart, `types` who comes
 */
export function arrivalsKit({ perHour = { QQQQ: 6 }, inUse = '23', seed = 1, stepS = 1, without = [], types = ['C17', 'K35R', 'C130', 'E3TF'], groundFt, fields: FIELDS = ALL, departures = [], sot = null, dcs: given, ...options } = {}) {
  const procedureOf = (type, end) => {
    const field = FIELDS.find(f => f.charts[end] && !without.includes(f.icao));
    return field && type !== 'RNAV' ? procedureFrom(field.charts[end].chart, field.charts[end].geometry, { end, type }) : null;
  };
  const spotAt = (id) => { const s = TAXIWAYS.spots.find(x => x.id === id); return s ? { lat: s.lat, lon: s.lon } : null; };
  const dcs = given ?? createFakeAircraft({ landAt: (p) => nearest(p).middle, spotAt, places: TAXIWAYS.spots.map(s => [s.id, s.lat, s.lon]) });
  const k = centersKit({ networksOf: FIELDS.includes(GROUND_FIELD) ? invented : undefined, sot, fields: FIELDS.map(f => f.file), procedureOf, points: [...TRAFFIC_POINTS, ...startPoints],
    approaches: FIELDS.map(f => ({ pos: f.ap, center: f.center, ...f.at, nm: 30, topFt: 14000 })), ...options });
  const arrivals = Object.entries(perHour).map(([field, n]) => ({ field, perHour: n, most: 3, types }));
  fs.writeFileSync(path.join(k.dir, 'traffic.json'), JSON.stringify({ flights: 0, inside: 'C_MID', dcsGroups: 'CRC', arrivals, departures }));
  k.mission.current = { airports: FIELDS.map(f => ({ ...f.middle, elev: 100 * FT, name: f.icao, icao: f.icao })), waypoints: [] };
  const dcsOrders = createDcsOrders({ evalLua: async (lua) => dcs.evalLua(lua), linkUp: () => true, wallClock: k.wallClock, log: k.log });
  const traffic = createTrafficWiring({ env: k.env, flight: k.flight, trackStore: k.trackStore, airspaces: { state: () => 'OK' }, procedureOf, groundFt,
    publishedPoints: { all: () => k.published.points }, theaterContext: { variationAt: () => 4, convergenceAt: () => 0, entry: () => SYRIA }, missionData: () => k.mission.current,
    dcsOrders, grpcClient: { linkState: 'connected', evalHook: async (lua) => dcs.hook.evalHook(lua) }, sot, weather: () => null, pressureAltFt: (altM) => altM / FT,
    missionClock: k.clock, wallClock: k.wallClock, signOnGraceMs: 15_000, random: seeded(seed), log: k.log });
  const use = (icao, end) => k.flight.store.apply({ source: 'world', subjectId: `${icao}/${end}`, fact: 'runwayUse', kind: 'fromWind', args: { use: k.directory.windUseOf(`${icao}/${end}`) } });
  for (const { icao } of FIELDS) if (inUse) use(icao, inUse);
  const acts = [];
  for (const kind of ['enter', 'answer', 'end']) {
    const real = k.flight.commands[kind];
    k.flight.commands[kind] = (c) => { const out = real(c); acts.push([c.hat, c.subjectId ?? null, c.text ?? c.answer ?? kind, out.ok ? null : out.refusal.refusal]); return out; };
  }

  async function step() {
    k.t.now += stepS * 1000;
    k.t.wall += stepS * 1000;
    for (const a of dcs.step(stepS)) {
      traffic.takesUnit({ id: a.id, name: a.name, callsign: a.name, coalition: 3, type: a.type, lat: a.lat, lon: a.lon, alt: a.alt, heading: a.heading, course: a.course,
        groundSpeed: a.groundSpeed, verticalSpeed: 0, player: null, category: 1, group: a.id, numberInGroup: 1 });
    }
    dcsOrders.tick();
    traffic.tickers[0].tick();
    k.flight.feed.tick();
    traffic.tickers.slice(1).forEach(t => t.tick());
    await new Promise(setImmediate);
  }
  async function run(s, done = () => false) {
    for (let i = 0; i < s; i += stepS) { await step(); if (done()) return true; }
    return false;
  }
  const active = () => Object.values(k.flight.store.world().flights).filter(f => f.life.state === 'ACTIVE');
  return { ...k, dcs, traffic, acts, use, run, active, trackOf: (id) => k.trackStore.get(`sim:${id}`),
    /** The aircraft as the fleet keeps it. */
    aircraft(id) { traffic.stop(); if (!fs.existsSync(path.join(k.dir, 'traffic-flights.json'))) return null; return JSON.parse(fs.readFileSync(path.join(k.dir, 'traffic-flights.json'), 'utf8')).aircraft.find(a => a.id === id) ?? null; },
    /** What was typed on the flight, `[position, text]`. */
    typed: (id) => acts.filter(([, subject, , why]) => subject === id && why === null).map(([hat, , text]) => [hat, text]),
    refused: () => acts.filter(([, , , why]) => why !== null) };
}
