'use strict';

// The track view (STATE-MODEL-PLAN-S2 Task 8; questions.md Q32 b): a radar track (src/tracks.js shape: `alt` metres
// MSL, `course` and `heading` degrees grid, `groundSpeed` m/s) turned into the Track the flight machines read. Unknown
// is null, never a guess; the machines treat null as not known.
//
// createTrackView(deps) owns the one memory the view needs, each track's recent courses. `trackOf(track)` is called once
// per track update (Task 10): it takes a sample and builds the view, which `viewOf(trackId)` then answers until the next
// update, so two lookups in one item see the same turn. `forget(trackId)` drops a track that left the picture.
//
// Track = { trackId, simulated, flown, lat, lon, altFt, aglFt, airborne, groundSpeedKt, courseDeg, code, turning, inClassA, inSurfaceArea,
//           highAltApproach, belowMissedAlt, finalNm(end), fafNm(end), onRunway(), passed(fix) }
//   simulated      true for an aircraft of src/traffic/, false for DCS's
//   flown          what a simulated aircraft has flown over (flight/cleared-path.js), null for DCS's
//   altFt          from `alt` (metres MSL)
//   aglFt          above the nearest field within its footprint (airborne.js footprintElevationM); beyond, null
//   airborne       airborne.js instantPhase: AIRBORNE true, ON_GROUND false, UNKNOWN null
//   courseDeg      true: grid course + the grid convergence (magnetic.js); no convergence known, null (the theater facts
//                  are never guessed, ADR 0170)
//   code           the Mode 3/A code the transponder model gives (surveillance/transponder.js), null when it is off
//   modeCFt        the Mode C report: the pressure altitude as the altimeter reads it (`pressureAltFt`, altimetry.js
//                  over the DCS weather and the theater's transition altitude); null with the transponder off or no
//                  transition altitude known
//   verticalFpm    feet per minute from the DCS vertical speed (+ up), null when DCS gives none
//   turning        the course changed by more than 3° over the last 2 s (local); null with no earlier sample in the 2 s
//                  (measured on the grid course: a difference needs no convergence)
//   inClassA       from 18,000 ft MSL to and including FL600 (14 CFR 71.33 a)
//   inSurfaceArea  the airspace reader's (airspace/areas.js)
//   finalNm, onRunway, passed: track-geometry.js. onRunway reads the heading (where the nose points: a
//                  stopped aircraft has no course), else the course (local)
//   fafNm(end)     the FAF's distance from the threshold of `end`, from the directory (questions.md Q7)
//   highAltApproach, belowMissedAlt: null (no data yet)

const { instantPhase, footprintElevationM, PHASES } = require('../surveillance/airborne.js');
const { MS_PER_KT } = require('../units');
const { norm, angleDiff } = require('./nav.js');
const G = require('./track-geometry.js');

const M_PER_FT = 0.3048;
const TURN_DEG = 3;
const TURN_WINDOW_MS = 2000;
const CLASS_A_FLOOR_FT = 18000;
const CLASS_A_CEILING_FT = 60000; // FL600

const DEPS = ['directory', 'missionData', 'pointIndex', 'airspaces', 'phaseConfig', 'transponders', 'convergenceAt', 'pressureAltFt', 'now'];
const FPM_PER_MS = 60 / M_PER_FT;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const AIRBORNE = { [PHASES.AIRBORNE]: true, [PHASES.ON_GROUND]: false };

/**
 * @param {{ directory, missionData: () => object|null, pointIndex: () => object|null, airspaces,
 *   phaseConfig: { minGroundSpeedKt, minAglFt }, transponders: { transponderOf(track) },
 *   convergenceAt: (lat, lon) => number|null, pressureAltFt: (altM) => number|null, now: () => number }} deps `missionData` and `pointIndex` are read when
 *   asked (they change at a mission load); `now` is the clock the 2 s turn window is measured on
 */
function createTrackView(deps) {
  const missing = DEPS.filter(k => deps[k] === undefined || deps[k] === null);
  if (missing.length) throw new Error(`createTrackView: missing ${missing.join(', ')}`);
  const { directory, missionData, pointIndex, airspaces, phaseConfig, transponders, convergenceAt, pressureAltFt, now } = deps;
  const samples = new Map(); // trackId -> [{ at, course }] within the turn window, oldest first
  const views = new Map();   // trackId -> the last Track

  /** The turn against the oldest course within the window, then this sample kept. */
  function turnOf(id, course, at) {
    const kept = (samples.get(id) ?? []).filter(s => at - s.at <= TURN_WINDOW_MS);
    const turning = course === null || kept.length === 0 ? null : angleDiff(course, kept[0].course) > TURN_DEG;
    if (course !== null) kept.push({ at, course });
    samples.set(id, kept);
    return turning;
  }

  /** Grid to true, or null. */
  function trueOf(gridDeg, pos) {
    if (!finite(gridDeg)) return null;
    const gamma = convergenceAt(pos.lat, pos.lon);
    return finite(gamma) ? norm(gridDeg + gamma) : null;
  }

  function build(track, turning) {
    const pos = { lat: track.lat, lon: track.lon };
    const md = missionData();
    const known = finite(pos.lat) && finite(pos.lon);
    const altFt = finite(track.alt) ? track.alt / M_PER_FT : null;
    const elevM = known && altFt !== null ? footprintElevationM(track, md) : null;
    const courseDeg = known ? trueOf(track.course, pos) : null;
    const facing = known ? trueOf(track.heading, pos) ?? courseDeg : null;
    const airborne = AIRBORNE[instantPhase(track, md, phaseConfig)] ?? null;
    const xpdr = transponders.transponderOf(track);
    const modeC = xpdr && finite(track.alt) ? pressureAltFt(track.alt) : null;
    return {
      trackId: track.id,
      simulated: track.simulated === true,
      flown: track.flown ?? null,
      limited: track.limited ?? null,
      landsAt: track.landsAt ?? null,
      refusedEnds: track.refusedEnds ?? [],
      taxisAt: track.taxisAt ?? null,
      taxisTo: track.taxisTo ?? null,
      openStands: track.openStands ?? [],
      approachLeg: track.approachLeg ?? null,
      lat: track.lat,
      lon: track.lon,
      altFt,
      aglFt: elevM === null ? null : (track.alt - elevM) / M_PER_FT,
      airborne,
      groundSpeedKt: finite(track.groundSpeed) ? track.groundSpeed / MS_PER_KT : null,
      courseDeg,
      code: xpdr?.code ?? null,
      modeCFt: finite(modeC) ? modeC : null,
      verticalFpm: finite(track.verticalSpeed) ? track.verticalSpeed * FPM_PER_MS : null,
      turning,
      inClassA: altFt === null ? null : altFt >= CLASS_A_FLOOR_FT && altFt <= CLASS_A_CEILING_FT,
      inSurfaceArea: known ? airspaces.inSurfaceArea({ ...pos, altFt }) : null,
      highAltApproach: null,
      belowMissedAlt: null,
      finalNm: (end) => (known ? G.finalNm(directory, pos, courseDeg, end) : null),
      fafNm: (end) => directory.endGeometry(end)?.fafNm ?? null,
      onRunway: () => (known && airborne !== true ? G.onRunway(directory, pos, facing) : null),
      passed: (fix) => known && G.passed(pointIndex(), pos, courseDeg, fix),
    };
  }

  /** A track update: one sample, one view (Q32 b). */
  function trackOf(track) {
    if (!track) return null;
    const id = String(track.id);
    const view = build(track, turnOf(id, finite(track.course) ? track.course : null, now()));
    views.set(id, view);
    return view;
  }

  return {
    trackOf,
    /** A view of a track that is no update (a coasting one, tracker/index.js): nothing is kept. */
    viewAt: (track) => build(track, null),
    viewOf: (trackId) => views.get(String(trackId)) ?? null,
    forget: (trackId) => { samples.delete(String(trackId)); views.delete(String(trackId)); },
  };
}

module.exports = { createTrackView };
