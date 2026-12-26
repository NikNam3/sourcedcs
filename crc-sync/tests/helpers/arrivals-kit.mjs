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
const { procedureFrom } = require('../../src/flight/approach-procedure.js');
const { projectPos, haversineM } = require('../../src/geo.js');
const { createFakeAircraft } = require('./fake-dcs-aircraft.js');

const FT = 0.3048;
const COURSE = 233;
const RUNWAY_M = 3000;
const place = (from, deg, m) => { const [lat, lon] = projectPos(from.lat, from.lon, deg, m); return { lat, lon }; };
const renamed = (chart, letters) => JSON.parse(JSON.stringify(chart).replaceAll('"QQ', `"${letters}`));

/** A field of the letter `x` (Q: QQQQ, QAP, QLC). */
function fieldAt(x, center, at) {
  const [icao, ap, lc] = [x.repeat(4), `${x}AP`, `${x}LC`];
  const other = place(at, COURSE, RUNWAY_M);
  const [to23, to05] = [inventedField({ at, courseTrue: COURSE }), inventedField({ at: other, courseTrue: COURSE - 180 })];
  const charts = { [`${icao}/23`]: { ...to23, chart: renamed(to23.chart, `${x}A`) }, [`${icao}/05`]: { ...to05, chart: renamed(to05.chart, `${x}B`) } };
  const positions = [ap, lc];
  const each = (v) => Object.fromEntries(positions.map(p => [p, v]));
  const end = (threshold, headingTrue) => ({ threshold, headingTrue, fafNm: null, approaches: ['TAC', 'ILS'] });
  const file = { config: { facility: `${x}FIELD`, displayOrder: 9, positions, positionRoles: { [ap]: 'AP', [lc]: 'LC' }, sections: each(['inbound', 'outbound']),
    create: [ap], file: [], transfers: [{ from: ap, to: lc, flow: 'arrival', controlAt: 'CHECK_IN', frequency: 'contact' }], outbound: { [ap]: { released: true, frequency: 'contact' } }, inbound: { [ap]: { controlAt: 'CHECK_IN' } },
    consolidation: { [lc]: [ap] }, positionClasses: each('CIVIL_ATC'), positionLetters: { [ap]: x, [lc]: `${x}T` }, positionRadars: each([]), frequencyOwners: [], positionServices: each([]), planFields: [],
    fields: { [icao]: { towered: true, positions, surface: { movementArea: lc, runways: lc },
      runways: [{ id: '05/23', widthFt: 148, ends: { 23: end(at, COURSE), '05': end(other, COURSE - 180) } }] } } } };
  return { icao, ap, lc, at, middle: place(at, COURSE, RUNWAY_M / 2), charts, file, center };
}
export const FIELDS = [fieldAt('Q', 'CTR_MID', { lat: 34, lon: 32.3 }), fieldAt('R', 'CTR_EAST', { lat: 34, lon: 36 })];
export const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / 1852;
const nearest = (p) => FIELDS.reduce((best, f) => (nm(p, f.at) < nm(p, best.at) ? f : best));

const startPoints = FIELDS.flatMap(f => Object.values(f.charts)).flatMap(({ chart }) => [...chart.starts, chart.missed])
  .map(({ fix, lat, lon }) => ({ name: fix, lat, lon, boundary: false, entry: null, exit: null }));

/**
 * @param {{ perHour?: Record<string, number>, inUse?: string, seed?, stepS?, without?: string[] }} [options] `perHour` by field, `inUse` the end in use at every field,
 *   `without` fields that have no chart, `types` who comes
 */
export function arrivalsKit({ perHour = { QQQQ: 6 }, inUse = '23', seed = 1, stepS = 1, without = [], types = ['C17', 'K35R', 'C130', 'E3TF'], groundFt, ...options } = {}) {
  const procedureOf = (type, end) => {
    const field = FIELDS.find(f => f.charts[end] && !without.includes(f.icao));
    return field && type !== 'RNAV' ? procedureFrom(field.charts[end].chart, field.charts[end].geometry, { end, type }) : null;
  };
  const dcs = createFakeAircraft({ landAt: (p) => nearest(p).middle });
  const k = centersKit({ fields: FIELDS.map(f => f.file), procedureOf, points: [...TRAFFIC_POINTS, ...startPoints],
    approaches: FIELDS.map(f => ({ pos: f.ap, center: f.center, ...f.at, nm: 30, topFt: 14000 })), ...options });
  const arrivals = Object.entries(perHour).map(([field, n]) => ({ field, perHour: n, most: 3, types }));
  fs.writeFileSync(path.join(k.dir, 'traffic.json'), JSON.stringify({ flights: 0, inside: 'C_MID', dcsGroups: 'CRC', arrivals }));
  k.mission.current = { airports: FIELDS.map(f => ({ ...f.middle, elev: 100 * FT, name: f.icao, icao: f.icao })), waypoints: [] };
  const traffic = createTrafficWiring({ env: k.env, flight: k.flight, trackStore: k.trackStore, airspaces: { state: () => 'OK' }, procedureOf, groundFt,
    publishedPoints: { all: () => k.published.points }, theaterContext: { variationAt: () => 4, convergenceAt: () => 0, entry: () => SYRIA }, missionData: () => k.mission.current,
    grpcClient: { linkState: 'connected', evalLua: async (lua) => dcs.evalLua(lua) }, weather: () => null, pressureAltFt: (altM) => altM / FT,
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
    aircraft(id) { traffic.stop(); return JSON.parse(fs.readFileSync(path.join(k.dir, 'traffic-flights.json'), 'utf8')).aircraft.find(a => a.id === id) ?? null; },
    /** What was typed on the flight, `[position, text]`. */
    typed: (id) => acts.filter(([, subject, , why]) => subject === id && why === null).map(([hat, , text]) => [hat, text]),
    refused: () => acts.filter(([, , , why]) => why !== null) };
}
