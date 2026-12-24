'use strict';

// The lowest altitudes an IFR flight is vectored at (crc-sync docs/adr/0209): on an Approach map the MVA sectors of the charts one of its
// radars stands in, on a Center map the MIA sectors. Their lines, and each sector's number in hundreds of feet. Pure.

import { isInside } from './radar-charts.js';

const TYPE = { APPROACH: 'MVA', CENTER: 'MIA' };
const EMPTY = { type: 'FeatureCollection', features: [] };

const covers = (features, { lon, lat }) => features.some(f => isInside([lon, lat], f.geometry.coordinates[0]));

/** Every edge once: two sectors share theirs, and a line on a line would be brighter. */
function edgesOf(features) {
  const edges = new Map();
  for (const { geometry: { coordinates: [ring] } } of features) {
    for (let i = 1; i < ring.length; i++) {
      const edge = [ring[i - 1], ring[i]];
      edges.set(edge.map(String).sort().join(), edge);
    }
  }
  return [...edges.values()];
}

/**
 * @param {object[][]} charts the features of each MINIMUM_ALTITUDES chart @param {string} type the map's
 * @param {{ lon: number, lat: number }[]} radars an Approach map's (approach-radars.js)
 */
export function minimumFeatures(charts, type, radars) {
  const shown = charts.map(c => c.filter(f => f.properties.type === TYPE[type])).filter(c => c.length && (type !== 'APPROACH' || radars.some(r => covers(c, r))));
  if (!shown.length) return EMPTY;
  const sectors = shown.flat();
  return { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: shown.flatMap(edgesOf) } },
    ...sectors.map(({ properties: { altitudeFt, labelAt } }) => ({ type: 'Feature', properties: { text: String(altitudeFt / 100) }, geometry: { type: 'Point', coordinates: labelAt } })),
  ] };
}
