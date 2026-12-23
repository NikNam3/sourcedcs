'use strict';

// The airspace probe (STATE-MODEL-PLAN-S4-ALERTS Task 17; ERAM's probe of special activity airspace, JO 7110.65 9-3-2):
// straight ahead along the flight's path (its course, or toward the fix it is cleared direct to, flight-runtime's
// part), at its altitude, each stepSec up to lookAheadMin, the first active airspace it needs permission for and has
// none: a BLOCK airspace with a hot block, or one always in force (PROHIBITED), at its own levels. "Within" is widened by 9-3-2's minima: laterally 3 NM
// (6 NM above FL600), vertically 500 ft (1,000 ft above FL290). Pure: `inOutline(id, point)` is the area's outline
// (airspace/areas.js isInside at a height inside it).

const { projectPos } = require('../geo.js');

const M_PER_NM = 1852;
const MS_PER_KT = M_PER_NM / 3600;
const SPOKES = 8;

/** 9-3-2: the minima at `hundreds` (FL) */
function minimaOf(hundreds) {
  return { lateralNm: hundreds > 600 ? 6 : 3, verticalFt: hundreds > 290 ? 1000 : 500 };
}

/** The point, and SPOKES points the lateral minimum around it. */
function around(lat, lon, nm) {
  const out = [[lat, lon]];
  for (let i = 0; i < SPOKES; i++) out.push(projectPos(lat, lon, (360 * i) / SPOKES, nm * M_PER_NM));
  return out;
}

function activeAt(area, altFt, verticalFt) {
  const meets = (b) => altFt >= b.lo * 100 - verticalFt && altFt <= b.hi * 100 + verticalFt;
  return area.rule === 'PROHIBITED' ? meets(area.band) : area.rule === 'BLOCK' && area.hot.some(meets);
}

/**
 * @param {{ lat, lon, courseTrue, groundSpeedKt, altFt }} f where the flight is and goes (courseTrue toward its fix)
 * @param {{ airspaces: {id, rule, hot, band}[], inOutline: (id, {lat, lon}) => boolean|null, entered: Set<string>,
 *   lookAheadMin: number, stepSec: number }} ctx `airspaces`: lookups.airspace's answers
 * @returns {{ airspace: string, minutes: number }|null}
 */
function probe(f, ctx) {
  if (![f.lat, f.lon, f.courseTrue, f.groundSpeedKt, f.altFt].every(Number.isFinite)) return null;
  const { lateralNm, verticalFt } = minimaOf(f.altFt / 100);
  const candidates = ctx.airspaces.filter(a => (a.rule === 'BLOCK' || a.rule === 'PROHIBITED') && !ctx.entered.has(a.id) && activeAt(a, f.altFt, verticalFt));
  if (!candidates.length) return null;
  for (let s = 0; s <= ctx.lookAheadMin * 60; s += ctx.stepSec) {
    const [lat, lon] = s === 0 ? [f.lat, f.lon] : projectPos(f.lat, f.lon, f.courseTrue, f.groundSpeedKt * MS_PER_KT * s);
    const ring = around(lat, lon, lateralNm);
    const hit = candidates.find(a => ring.some(([la, lo]) => ctx.inOutline(a.id, { lat: la, lon: lo }) === true));
    if (hit) return { airspace: hit.id, minutes: Math.max(0, Math.round(s / 60)) };
  }
  return null;
}

module.exports = { probe, minimaOf };
