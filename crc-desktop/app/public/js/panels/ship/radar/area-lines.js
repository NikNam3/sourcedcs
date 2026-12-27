'use strict';

// The outlines of the areas round the ship that a radar shows, in miles from her: those that are active, by the radar maps' own rule.

import { airspaceAreas, airspaceRows } from '../../airspace/airspace-store.js';
import { missionHhmm, worksAirports } from '../../../maps/airspace-facts.js';
import { buildRadarAirspace } from '../../../maps/radar-features.js';
import { awayFrom, milesOf } from './sea-plane.js';

const FAR_NM = 170;
const SHOW = Object.freeze({ sectors: false, tma: false, ctr: false, areas: true, training: false, names: false });

/** @returns {{ dx, dy }[][]} */
export function areaLines(at) {
  const { lines } = buildRadarAirspace(airspaceAreas(), airspaceRows(), { hats: [], show: SHOW, now: missionHhmm(), worksAirports });
  return lines.features.map(f => f.geometry.coordinates.map(([lon, lat]) => awayFrom(at, { lat, lon }))).filter(line => line.some(p => milesOf(p) < FAR_NM));
}
