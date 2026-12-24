'use strict';

/* Invented charts and navaids around Incirlik (crc-sync docs/adr/0202), for the specs and the try-out. */

const feature = (type, name, form, coordinates, more = {}) => ({ type: 'Feature', properties: { type, name, ...more }, geometry: { type: form, coordinates } });
const box = (west, south, east, north) => [[[west, south], [east, south], [east, north], [west, north], [west, south]]];
const chart = (kind, features) => ({ kind, source: 'MADE-UP', cycle: '2026-01-01', geojson: { type: 'FeatureCollection', features } });

const CHARTS = {
  'Syria/XX-AIRSPACE': chart('AIRSPACE', [
    feature('TMA', 'QQ TMA', 'Polygon', box(36.4, 37.6, 37.6, 38.5), { limits: '3500FT–FL240' }),
    feature('CTR', 'QQXX CTR', 'Polygon', box(36.8, 37.9, 37.1, 38.1), { limits: 'SFC–4000FT' }),
  ]),
  // Two sectors: Incirlik's radars stand in the first
  'Syria/XX-MVA': chart('MINIMUM_ALTITUDES', [
    feature('MVA', null, 'Polygon', box(34.9, 36.5, 35.9, 37.4), { altitudeFt: 2200, labelAt: [35.6, 36.8] }),
    feature('MVA', null, 'Polygon', box(34.9, 37.4, 35.9, 37.9), { altitudeFt: 14400, labelAt: [35.4, 37.7] }),
  ]),
  'Syria/XX-AIRWAYS': chart('AIRWAYS', [
    feature('LOW', 'QA1', 'LineString', [[33.8, 37.7], [35.4, 37.5], [37.2, 38.0], [39.6, 38.3]]),
    feature('LOW', 'QA2', 'LineString', [[34.6, 38.9], [35.4, 37.5], [37.2, 38.0]]),
    feature('HIGH', 'QM10', 'LineString', [[33.5, 36.9], [36.2, 37.6], [38.9, 37.2]]),
  ]),
};
const navaid = (lat, lon, kind) => ({ lat, lon, boundary: false, navaid: kind, entry: null, exit: null, source: 'MADE-UP-NAV', cycle: '2026-01-01' });
const NAVAIDS = { QQA: navaid(37.5, 35.4, 'VOR/DME'), QQB: navaid(38.0, 37.2, 'VORTAC'), QQC: navaid(37.2, 36.6, 'NDB') };

const ITEMS = [['charts', 'all', CHARTS], ['points', 'published', NAVAIDS]];
async function putCharts(send) {
  for (const [domain, item, records] of ITEMS) for (const [key, record] of Object.entries(records)) await send(domain, item, { op: 'put', key, record });
}
async function deleteCharts(send) {
  for (const [domain, item, records] of ITEMS) for (const key of Object.keys(records)) await send(domain, item, { op: 'delete', key });
}

module.exports = { putCharts, deleteCharts };
