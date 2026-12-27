// What the tests of a ship's route share: a sea on DCS's real coast, an air plan, and a judge that measures a route by itself,
// with the outline and the coast and not with the planner's own chart.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { decodeGrid } = require('../src/terrain-grid.js');
const { insideOutline } = require('../src/airspace/geometry/containment.js');
const { haversineM, bearingDeg } = require('../src/geo.js');
const { createSea } = require('../src/ship/sea.js');
const { createSeaChart } = require('../src/ship/sea-chart.js');
const { planRoute } = require('../src/ship/planner.js');
const { poseAt } = require('../src/ship/route-reads.js');

export const MIN = 60_000;
export const NOW = Date.UTC(2020, 5, 1, 12, 0);
export const DECK_DEG = 9;
export const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / 1852;
export const degBetween = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

const file = path.join(import.meta.dirname, '../data/terrain/Syria-500m.terrain.gz');
export const SEA = createSea(decodeGrid(zlib.gunzipSync(fs.readFileSync(file)), { theater: 'Syria' }));

/** A made-up area between Cyprus and Syria: nobody's airspace. */
export const AREA = Object.freeze({
  outlines: [{ source: 'POLYGON', points: [[35.9, 33.0], [35.9, 35.7], [34.6, 35.7], [34.5, 35.1], [34.1, 34.6], [33.4, 34.6], [32.8, 34.5], [32.8, 33.8], [34.4, 33.6], [34.7, 34.1], [35.0, 34.1], [35.0, 33.5]] }],
  holes: [], southLat: 34.45, middle: { lat: 35.04, lon: 34.82 },
});
export const CHART = createSeaChart({ area: AREA, coastNm: SEA.coastNm });

export const windowOf = (id, kind, inMin, minutes, more = {}) => ({ id, kind, event: null, startAt: NOW + inMin * MIN, minutes, openedAt: null, state: 'PLANNED', ...more });
export const wind = (fromDeg, kt, gustKt = 0) => ({ fromDeg, kt, gustKt });
export const ship = (more = {}) => ({ lat: 35.07, lon: 34.9, headingDeg: 90, kt: 10, ...more });
export const plan = (q) => planRoute({ now: NOW, ship: ship(), windows: [], wind: wind(245, 10), minWindKt: 22, deckDeg: DECK_DEG, chart: CHART, ...q });

/** Minutes from NOW, to read in a test. */
export const inMin = (at) => Math.round((at - NOW) / MIN * 10) / 10;

function isAllowed({ lat, lon }, area) {
  return area.outlines.some(o => insideOutline(o, [lat, lon])) && !area.holes.some(o => insideOutline(o, [lat, lon]))
    && (area.southLat === null || lat >= area.southLat) && SEA.coastNm(lat, lon) >= 12;
}

/** What is wrong with a route, in words; [] when nothing is. */
export function faultsOf(route, { area = AREA, untilMin = 400 } = {}) {
  const out = [];
  const say = (at, what) => out.push(`${inMin(at)}: ${what}`);
  route.segments.forEach((s, i) => {
    const next = route.segments[i + 1];
    if (!next) return;
    if (next.fromAt !== s.toAt) say(s.toAt, 'a gap in time');
    const end = poseAt(route, s.toAt - 1);
    if (nmBetween(end, next.from) > 0.01) say(s.toAt, `a jump of ${nmBetween(end, next.from).toFixed(2)} NM`);
    if (degBetween(end.courseDeg, next.from.courseDeg) > 0.5) say(s.toAt, 'a kink');
    if (s.kt < 4.99 || s.kt > 30.01) say(s.fromAt, `${s.kt} kt`);
  });
  const to = Math.min(route.segments.at(-1).toAt, NOW + untilMin * MIN);
  for (let at = route.plannedAt; at < to; at += MIN / 2) if (!isAllowed(poseAt(route, at), area)) say(at, 'outside her sea');
  for (const leg of route.legs) {
    if (leg.crossKt > 7.2 || leg.crossKt < -7.2) say(leg.startAt, `${leg.crossKt} kt across`);
    for (let at = Math.max(leg.startAt, route.plannedAt); at < leg.closeAt; at += MIN) {
      const p = poseAt(route, at);
      if (degBetween(p.courseDeg, leg.courseDeg) > 0.01) say(at, 'off her course on a leg');
    }
    for (const id of leg.windows) {
      const w = route.windows[id];
      if (w.startAt > NOW && w.startAt < leg.steadyAt) say(w.startAt, `${id} opens before she is steady`);
      if (w.endAt > leg.closeAt) say(w.endAt, `${id} runs on after her leg`);
    }
  }
  return out;
}

export { bearingDeg, poseAt, planRoute, createSeaChart, createSea };
