// The PAR sensor tests' world (src/par/, docs/adr/0190): the shipped Incirlik facility file (LTAG 05 and 23 carry a
// `par`) beside the Konya fixture (a PAR of another field), and flights built as the engine tests build them.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { engineWorld } from './flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../../src/facility/directory.js');
const { newPlace } = require('../../src/flight/record.js');
const geometry = require('../../src/par/geometry.js');

const ROOT = path.join(import.meta.dirname, '..', '..');
const json = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const facility = (p) => { const config = json(p); return { id: config.facility, config }; };

export const DIRECTORY = createDirectory([
  facility(path.join(ROOT, 'config/efsp-facility-incirlik.json')),
  facility(path.join(ROOT, 'tests/fixtures/facility-s2/efsp-facility-konya.json')),
]);
export const TUNING = Object.freeze({ sampleMs: 500, trailPlots: 12,
  coverage: Object.freeze({ rangeNm: 20, azimuthHalfDeg: 15, elevationMinDeg: -1, elevationMaxDeg: 7, apexBeyondNm: 0.5 }) });
export const THR05 = Object.freeze({ lat: 36.99382, lon: 35.41255 });
export const LTAG_FT = 238;
export const APPROACH = (type = 'PA', runwayEnd = 'LTAG/05') => ({ type, runwayEnd, straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null });

/** The engine world with the PAR ends' places carrying `parApproach`, its values `set` (`{ 'LTAG/05': { gpaDeg: 3.1 } }`). */
export function parWorld(setup = {}, set = {}) {
  const w = engineWorld(setup);
  for (const end of ['LTAG/05', 'LTAG/23']) {
    w.places[end] = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'parApproach'] });
    const values = { ...w.places[end].facts.parApproach.values, ...(set[end] ?? {}) };
    w.places[end].facts.parApproach = { state: Object.values(values).some(v => v !== null) ? 'SET' : 'DEFAULTS', values, version: 0 };
  }
  return w;
}

/** f1 on a `type` approach to `end`, airborne, its control as given (`['HELD', { holder: 'PAR' }]`). */
export const onFinal = (control, { type = 'PA', end = 'LTAG/05', lateral = 'APPROACH_CLEARED', surface = 'AIRBORNE', track = 11 } = {}) => {
  const w = parWorld({ f1: { control, surface: [surface], lateral: [lateral, { approach: APPROACH(type, end) }] } });
  w.flights.f1 = { ...w.flights.f1, bindings: { track } };
  return w;
};

/**
 * A DCS track `nm` before LTAG/05's threshold on its course, `heightFt` above the TDZE (default: on a 3.00 glidepath
 * through 50 ft), `rightFt` right of the course.
 */
export function trackOn(id, nm, { heightFt = null, rightFt = 0, tdzeFt = LTAG_FT, gpaDeg = 3, extra = {} } = {}) {
  const back = geometry.offsetPoint(THR05.lat, THR05.lon, 232.7, nm * 1852);
  const p = rightFt ? geometry.offsetPoint(back.lat, back.lon, 142.7, rightFt * 0.3048) : back;
  const h = heightFt ?? 50 + nm * geometry.FT_PER_NM * Math.tan(gpaDeg * Math.PI / 180);
  return { id, lat: p.lat, lon: p.lon, alt: (tdzeFt + h) / geometry.FT_PER_M, heading: 52.7, course: 52.7, groundSpeed: 72, verticalSpeed: -3.8, category: 1, ...extra };
}
