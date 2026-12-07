'use strict';

// Where a track is against the facility directory's runways, a fix and the airspace (STATE-MODEL-PLAN-S2 Task 8; the
// track view's geometric members). Pure functions of a position `{ lat, lon }`, a true direction and the directory;
// unknown answers null (or false where the machines read a boolean), never a guess.
//
//   finalNm(end)   the distance to the threshold along the end's heading when the course is within 30° of that heading
//                  and the track lies inside the 30° cone of the extended centreline in front of the threshold (local:
//                  "on final" is aligned with the runway, so a parallel track abeam is not on final)
//   onRunway       the one end whose runway segment (its two thresholds) lies within 75 m and whose heading is within 30°
//                  of the direction; several or none is null (local)
//   passed(fix)    the fix within 1 NM and behind the course (more than 90° off it) (local)
//   surface area   P/CG SURFACE AREA: "the airspace contained by the lateral boundary of the Class B, C, D, or E airspace
//                  designated for an airport that begins at the surface"; a jurisdiction area of one of those classes
//                  whose floor is the surface (altLowerFt null or ≤ 0)

const { M_PER_NM, angleDiff, bearingDeg, distanceM, segmentDistanceM } = require('./nav.js');

const FINAL_COURSE_DEG = 30;
const FINAL_CONE_DEG = 30;
const RUNWAY_HALF_WIDTH_M = 75;
const RUNWAY_COURSE_DEG = 30;
const PASSED_NM = 1;
const SURFACE_CLASSES = Object.freeze(['B', 'C', 'D', 'E']);

/** @returns {number|null} NM to the threshold of `end` on final, else null */
function finalNm(directory, pos, courseDeg, end) {
  const g = directory.endGeometry(end);
  if (!g || courseDeg === null || angleDiff(courseDeg, g.headingTrue) > FINAL_COURSE_DEG) return null;
  const d = distanceM(pos, g.threshold);
  if (d === 0) return 0;
  const toThreshold = bearingDeg(pos, g.threshold);
  const off = angleDiff(toThreshold, g.headingTrue);
  return off > FINAL_CONE_DEG ? null : (d * Math.cos(off * Math.PI / 180)) / M_PER_NM;
}

/** @returns {string|null} the runway end the track is on (see the head) */
function onRunway(directory, pos, directionDeg) {
  if (directionDeg === null) return null;
  const hits = [];
  for (const field of directory.fieldIds()) {
    for (const end of directory.endsOfField(field)) {
      const g = directory.endGeometry(end);
      const others = directory.runwayEnds(end).filter(e => e !== end);
      if (others.length !== 1 || angleDiff(directionDeg, g.headingTrue) > RUNWAY_COURSE_DEG) continue;
      const far = directory.endGeometry(others[0]);
      if (segmentDistanceM(pos, g.threshold, far.threshold) <= RUNWAY_HALF_WIDTH_M) hits.push(end);
    }
  }
  return hits.length === 1 ? hits[0] : null;
}

/** The fix's position in the point index: a mission nav point, else a ROUTE fix (route-geometry.js buildPointIndex). */
function fixAt(index, name) {
  if (!index || typeof name !== 'string') return null;
  const k = name.trim().toUpperCase();
  return index.navPoints.get(k) ?? index.routeFixes.get(k) ?? null;
}

/** @returns {boolean} the track has passed `fix` (see the head) */
function passed(index, pos, courseDeg, fix) {
  const p = fixAt(index, fix);
  if (!p || courseDeg === null) return false;
  return distanceM(pos, p) <= PASSED_NM * M_PER_NM && angleDiff(bearingDeg(pos, p), courseDeg) > 90;
}

/** @returns {boolean|null} inside a surface area; null when the point cannot be judged */
function inSurfaceArea(airspaces, point) {
  if (![point.lat, point.lon, point.altFt].every(Number.isFinite)) return null;
  const j = airspaces.jurisdictionAt(point);
  if (!j || j.fallback || !SURFACE_CLASSES.includes(j.airspaceClass)) return false;
  const def = airspaces.jurisdictionAreas().find(d => d.airspaceId === j.airspaceId);
  return !!def && (def.altLowerFt === null || def.altLowerFt === undefined || def.altLowerFt <= 0);
}

module.exports = { finalNm, onRunway, passed, fixAt, inSurfaceArea };
