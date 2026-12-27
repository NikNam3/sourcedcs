'use strict';

// The control zones on a Ground map (docs/adr/0201 §6), which the tower works on too: the outlines a radar map draws under its CTR switch, from the airspaces
// and from the charts. The zone round the airfield says how far out the map goes (zoom-limits.js).

import { airspaceAreas } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { missionHhmm, worksAirports } from './airspace-facts.js';
import { chartFeatures, onCharts } from './charts.js';
import { chartOutlines, isInside } from './radar-charts.js';
import { buildRadarAirspace } from './radar-features.js';

const ZONES_ONLY = { ctr: true, tma: false, names: false, bright: 3 };

let kept = null; // asked twice a second for every Ground map
onEfspChanged(['airspace', 'snapshot'], () => { kept = null; });
onCharts(() => { kept = null; });

/** @returns {[number, number][][]} every control zone as a closed ring of [lon, lat] */
export function zoneRings() {
  kept ??= [...chartOutlines(chartFeatures('AIRSPACE'), ZONES_ONLY).lines,
    ...buildRadarAirspace(airspaceAreas(), [], { hats: [], show: ZONES_ONLY, now: missionHhmm(), worksAirports }).lines.features].map(f => f.geometry.coordinates);
  return kept;
}

/** The zone an airfield lies in, or null. @param {{ lat: number, lon: number }} at */
export const zoneRound = (at) => zoneRings().find(ring => isInside([at.lon, at.lat], ring)) ?? null;
