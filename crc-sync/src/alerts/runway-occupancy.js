'use strict';

// Each target against one field's runways (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X). A target is
// `{ trackId, lat, lon, airborne, aglFt, groundSpeedKt, courseTrue }` (runway-kind.js makes it from the picture); unknown
// values are null and never match.
//   on the runway   low (not airborne, or at most LOW_AGL_FT) and within half the runway's width (plus MARGIN_M) of its
//                   centreline between the thresholds. DEPARTING when rolling (groundSpeedKt >= rollingKt) along it
//                   (within alignDeg of an end's heading; `end` that end), else OCCUPANT (stopped, taxiing onto or across it)
//   arriving        airborne, on final to one end (track-geometry.js finalNm: aligned and inside the cone) and at most
//                   arrivalSec from its threshold at the present ground speed
//   taxiway landing airborne or low, at least TAXIWAY_LANDING_KT, within half a taxiway's width (plus MARGIN_M) of its
//                   centreline and within TAXIWAY_ALIGN_DEG of it, over no runway
// Pure.

const { finalNm } = require('../flight-runtime/track-geometry.js');
const { angleDiff, M_PER_NM } = require('../flight-runtime/nav.js');
const { along, nearestOnLine } = require('./runway-layout.js');

const { LOW_AGL_FT } = require('./target.js');
const MARGIN_M = 10;
const ARRIVAL_AGL_FT = 3000;
const TAXIWAY_LANDING_KT = 50;
const TAXIWAY_LANDING_AGL_FT = 200;
const TAXIWAY_ALIGN_DEG = 15;
const MS_PER_KT = M_PER_NM / 3600;

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const isLow = (t) => t.airborne === false || (finite(t.aglFt) && t.aglFt <= LOW_AGL_FT);
const aligned = (course, heading, deg) => finite(course) && angleDiff(course, heading) <= deg;

/** The layout's ends as track-geometry.js asks a directory for them. */
const endsAsDirectory = (layout) => {
  const ends = new Map(layout.runways.flatMap(r => r.ends.map(e => [e.end, e])));
  return { endGeometry: (end) => (ends.has(end) ? { threshold: ends.get(end).threshold, headingTrue: ends.get(end).headingTrue } : null) };
};

const overRunway = (layout, p) => layout.runways.find(r => along(p, r.a, r.b).dist <= r.widthM / 2 + MARGIN_M) ?? null;

/**
 * @param {object} layout runway-layout.js
 * @param {object[]} targets
 * @param {{ arrivalSec: number, alignDeg: number, rollingKt: number }} cfg alerting.json runwaySafety
 * @returns {{ onRunway: Map<string, object[]>, arriving: Map<string, object[]>, taxiwayLandings: object[] }}
 */
function occupancy(layout, targets, cfg) {
  const onRunway = new Map(layout.runways.map(r => [r.id, []]));
  const arriving = new Map(layout.runways.map(r => [r.id, []]));
  const taxiwayLandings = [];
  const dir = endsAsDirectory(layout);
  for (const t of targets) {
    if (!finite(t.lat) || !finite(t.lon)) continue;
    const p = layout.local(t);
    const runway = overRunway(layout, p);
    if (runway && isLow(t)) {
      const along1 = runway.ends.find(e => aligned(t.courseTrue, e.headingTrue, cfg.alignDeg));
      const rolling = finite(t.groundSpeedKt) && t.groundSpeedKt >= cfg.rollingKt && !!along1;
      onRunway.get(runway.id).push(rolling ? { ...t, role: 'DEPARTING', end: along1.end } : { ...t, role: 'OCCUPANT' });
      continue;
    }
    if (t.airborne === true && finite(t.groundSpeedKt) && t.groundSpeedKt > 0 && finite(t.courseTrue) && (!finite(t.aglFt) || t.aglFt <= ARRIVAL_AGL_FT)) {
      for (const r of layout.runways) {
        for (const e of r.ends) {
          const nm = finalNm(dir, t, t.courseTrue, e.end);
          if (nm !== null && (nm * M_PER_NM) / (t.groundSpeedKt * MS_PER_KT) <= cfg.arrivalSec) arriving.get(r.id).push({ ...t, end: e.end, nm });
        }
      }
    }
    if (!runway && (t.airborne === true || isLow(t)) && finite(t.groundSpeedKt) && t.groundSpeedKt >= TAXIWAY_LANDING_KT
      && (!finite(t.aglFt) || t.aglFt <= TAXIWAY_LANDING_AGL_FT)) {
      for (const twy of layout.taxiways) {
        const near = nearestOnLine(p, twy.line);
        const along2 = near && finite(t.courseTrue) && Math.min(angleDiff(t.courseTrue, near.headingTrue), angleDiff(t.courseTrue, near.headingTrue + 180)) <= TAXIWAY_ALIGN_DEG;
        if (near && near.dist <= twy.widthM / 2 + MARGIN_M && along2) { taxiwayLandings.push({ ...t, taxiway: twy.id }); break; }
      }
    }
  }
  return { onRunway, arriving, taxiwayLandings };
}

module.exports = { occupancy };
