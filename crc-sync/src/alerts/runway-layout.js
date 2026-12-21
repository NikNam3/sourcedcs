'use strict';

// A field's runways as the runway safety logic reads them (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X): each runway's
// two thresholds, its width in metres and its ends (`<field>/<end>`, as the flight machines name them); which runways
// depend on each other, because they cross or because their extended centrelines meet within CONVERGE_M of both
// (converging runways: an arrival to one and a departure or arrival on the other can meet); and the taxiway centrelines.
// Pure, worked out once per field from the directory's fieldLayout. Plane geometry in metres around the field's first
// threshold (nav.js localM), good over an airfield.

const { localM } = require('../flight-runtime/nav.js');

const M_PER_FT = 0.3048;
const CONVERGE_M = 1852;        // [SOURCE-DEFINED] the centrelines meet within 1 NM of both runways
const PARALLEL_DEG = 15;        // closer than this to parallel never converges (parallel runways are another logic)

const cross = (a, b) => a.x * b.y - a.y * b.x;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });

/** The parameter along a-b (0..1 on the segment) of the nearest point to p, and its distance. */
function along(p, a, b) {
  const e = sub(b, a); const q = sub(p, a);
  const len2 = e.x * e.x + e.y * e.y;
  const t = len2 === 0 ? 0 : (q.x * e.x + q.y * e.y) / len2;
  const c = Math.max(0, Math.min(1, t));
  return { t, dist: Math.hypot(q.x - c * e.x, q.y - c * e.y) };
}

/** Where the infinite lines a1-a2 and b1-b2 meet, or null when they are near parallel. */
function meet(a1, a2, b1, b2) {
  const r = sub(a2, a1); const s = sub(b2, b1);
  const d = cross(r, s);
  const sin = Math.abs(d) / (Math.hypot(r.x, r.y) * Math.hypot(s.x, s.y));
  if (sin < Math.sin(PARALLEL_DEG * Math.PI / 180)) return null;
  const t = cross(sub(b1, a1), s) / d;
  return { x: a1.x + t * r.x, y: a1.y + t * r.y };
}

function dependentPair(r1, r2) {
  const p = meet(r1.a, r1.b, r2.a, r2.b);
  return !!p && along(p, r1.a, r1.b).dist <= CONVERGE_M && along(p, r2.a, r2.b).dist <= CONVERGE_M;
}

/**
 * @param {string} fieldId
 * @param {{ runways: object[], taxiways: object[] }} data directory.fieldLayout(fieldId)
 */
function runwayLayout(fieldId, data) {
  const first = Object.values(data.runways[0].ends)[0].threshold;
  const at = (p) => localM(first, p);
  const runways = data.runways.map((r) => {
    const ends = Object.keys(r.ends).sort().map(e => ({ end: `${fieldId}/${e}`, threshold: r.ends[e].threshold, headingTrue: r.ends[e].headingTrue }));
    return { id: r.id, widthM: r.widthFt * M_PER_FT, ends, a: at(ends[0].threshold), b: at(ends[ends.length - 1].threshold) };
  });
  const dependent = new Map(runways.map(r => [r.id, new Set()]));
  for (const r1 of runways) for (const r2 of runways) if (r1 !== r2 && dependentPair(r1, r2)) dependent.get(r1.id).add(r2.id);
  const taxiways = (data.taxiways || []).map(t => ({ id: t.id, widthM: t.widthFt * M_PER_FT, line: t.line.map(at) }));
  return { fieldId, origin: first, runways, dependent, taxiways, local: at };
}

/** Distance from local point p to the polyline, and the segment's direction there (degrees true), or null. */
function nearestOnLine(p, line) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const { dist } = along(p, line[i - 1], line[i]);
    if (!best || dist < best.dist) {
      const e = sub(line[i], line[i - 1]);
      best = { dist, headingTrue: ((Math.atan2(e.x, e.y) * 180 / Math.PI) + 360) % 360 };
    }
  }
  return best;
}

module.exports = { runwayLayout, nearestOnLine, along, CONVERGE_M };
