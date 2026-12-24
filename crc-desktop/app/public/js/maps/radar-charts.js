'use strict';

// What a radar map draws of the charts (charts.js): TMAs and control zones as the lines of the airspaces are, and the airways of one half
// of the sky, on a Center map inside my own airspace only. Pure.

import { litColours, RADAR_COLOURS } from './radar-colours.js';

const line = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
const collection = (features) => ({ type: 'FeatureCollection', features });

const middleOf = (ring) => [0, 1].map(i => (Math.min(...ring.map(p => p[i])) + Math.max(...ring.map(p => p[i]))) / 2);

/**
 * The outlines and their names, as features like radar-features.js's.
 * @param {{ tma: boolean, ctr: boolean, names: boolean }} show
 */
export function chartOutlines(features, show) {
  const lines = [], names = [], colours = litColours(RADAR_COLOURS, show.bright);
  for (const { properties: { type, name, limits }, geometry: { coordinates: [ring] } } of features) {
    const zone = type === 'CTR';
    if (!(zone ? show.ctr : show.tma)) continue;
    lines.push(line(ring, { id: name, colour: zone ? colours.sector : colours.tma, dashed: zone, hot: false, tip: [name, limits].filter(Boolean).join('\n') }));
    if (show.names && name) names.push({ type: 'Feature', properties: { id: name, text: name, colour: colours.text }, geometry: { type: 'Point', coordinates: middleOf(ring) } });
  }
  return { lines, names };
}

/** Is the point inside the ring? Both [lon, lat]. */
export function isInside([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Where from `a` to `b`, 0 to 1, the line crosses a ring's edges. */
function crossings([ax, ay], [bx, by], ring) {
  const out = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [px, py] = ring[j], [ex, ey] = [ring[i][0] - px, ring[i][1] - py], [dx, dy] = [bx - ax, by - ay];
    const cross = dx * ey - dy * ex;
    if (cross === 0) continue;
    const t = ((px - ax) * ey - (py - ay) * ex) / cross, u = ((px - ax) * dy - (py - ay) * dx) / cross;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) out.push(t);
  }
  return out;
}

/** The parts of the leg from `a` to `b` that lie in one of the rings. */
export function legInside(a, b, rings) {
  const cuts = [0, ...rings.flatMap(r => crossings(a, b, r)).sort((p, q) => p - q), 1];
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const parts = [];
  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1], cuts[i]];
    if (to - from < 1e-9 || !rings.some(r => isInside(at((from + to) / 2), r))) continue;
    const last = parts.at(-1);
    if (last && last[1] === from) last[1] = to; else parts.push([from, to]);
  }
  return parts.map(([from, to]) => [at(from), at(to)]);
}

const HALF = { Low: 'LOW', High: 'HIGH' };

/**
 * The airways, a leg several of them share drawn once with all their names.
 * @param {object[]} features the AIRWAYS charts' @param {'Off'|'Low'|'High'} which
 * @param {[number, number][][]|null} inside rings of [lon, lat] they are cut to; null: all of them
 */
export function airwayLines(features, which, inside) {
  const legs = new Map();
  for (const { properties: { type, name }, geometry: { coordinates } } of features) {
    if (type !== HALF[which]) continue;
    for (let i = 1; i < coordinates.length; i++) {
      const ends = [coordinates[i - 1], coordinates[i]], key = ends.map(String).sort().join();
      const leg = legs.get(key) ?? { ends, names: new Set() };
      leg.names.add(name);
      legs.set(key, leg);
    }
  }
  return collection([...legs.values()].flatMap(({ ends, names }) => (inside ? legInside(...ends, inside) : [ends])
    .map(part => line(part, { tip: [...names].sort().join(' ') }))));
}
