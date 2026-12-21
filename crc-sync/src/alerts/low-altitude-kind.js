'use strict';

// LA, the low-altitude alert as an alert kind (STATE-MODEL-PLAN-S4-ALERTS Tasks 15, 16; STARS MSAW, P/CG LOW ALTITUDE
// ALERT): for every track bound to a flight and reporting Mode C,
//   the approach path monitor (approach-path.js) on final to an end with a published glidepath, its Mode C above the
//     threshold's DCS elevation: `LA:<track>` with `apm: true`
//   else the general terrain monitor (low-altitude.js), unless the track is on final to the end it is cleared to (the
//     approach path monitor's place) or inside an airport's inhibit area, within INHIBIT_NM of any runway end (STARS
//     adapts MSAW inhibit areas round its airports, or every departure and pattern alerts): `LA:<track>`
// Shown at the flight's track control (audience.js), audible, `LA` in line 0. STARS's per-track inhibit by the
// controlling Position (inhibitTrack; inhibit-wire.js). No terrain cache for the theater: no LA at all, and `off()`
// says so (the frame's `lowAltitude: 'OFF'`, the LA/CA/MCI list's `LA OFF`).

const { finalNm } = require('../flight-runtime/track-geometry.js');
const { distanceM } = require('../flight-runtime/nav.js');
const { targetOf } = require('./target.js');
const { clearedEnd } = require('./arrival-runway.js');
const { lowAltitudeOf } = require('./low-altitude.js');
const { approachPathOf } = require('./approach-path.js');

const M_PER_FT = 0.3048;
const INHIBIT_NM = 2; // SOURCE-DEFINED: the inhibit area round each runway end

/**
 * @param {object} deps
 * @param {{ grid: object|null, elevationAt: (lon, lat) => number|null }} deps.terrainStore
 * @param {object} deps.directory fieldIds, endsOfField, endGeometry, glidepathOf
 * @param {(trackId) => object|null} deps.flightOfTrack
 * @param {(track) => number|null} deps.modeCFt the Mode C report of a track (transponder on), feet
 * @param {() => object|null} deps.missionData
 * @param {(lat, lon) => number|null} deps.convergenceAt
 * @param {{ lowAltitude: object, approachPath: object }} deps.config alerting.json
 */
function createLowAltitudeKind(deps) {
  const { terrainStore, directory, flightOfTrack, modeCFt, missionData, convergenceAt, config } = deps;
  const allEnds = directory.fieldIds().flatMap(f => directory.endsOfField(f));
  const glidepathEnds = allEnds.filter(e => directory.glidepathOf(e));
  const thresholds = allEnds.map(e => directory.endGeometry(e)?.threshold).filter(Boolean);
  const inhibited = new Set();
  const elevationAt = (lon, lat) => terrainStore.elevationAt(lon, lat);

  function apm(t, modeC, flight) {
    for (const end of glidepathEnds) {
      const nm = finalNm(directory, t, t.courseTrue, end);
      if (nm === null) continue;
      const g = directory.endGeometry(end);
      const thrM = elevationAt(g.threshold.lon, g.threshold.lat);
      if (!Number.isFinite(thrM)) continue;
      const hit = approachPathOf({ finalNm: nm, fafNm: g.fafNm, heightFt: modeC - thrM / M_PER_FT, glidepath: directory.glidepathOf(end) }, config.approachPath);
      if (hit) return { id: `LA:${t.trackId}`, kind: 'LA', apm: true, end, belowDeg: hit.belowDeg, callsign: flight.callsign ?? null };
    }
    return null;
  }

  function inInhibitArea(t, flight) {
    if (thresholds.some(th => distanceM(t, th) <= INHIBIT_NM * 1852)) return true;
    const end = clearedEnd(flight);
    return !!end && t.courseTrue !== null && finalNm(directory, t, t.courseTrue, end) !== null;
  }

  return {
    off: () => !terrainStore.grid,
    find(tracks) {
      if (!terrainStore.grid) return [];
      const md = missionData();
      const out = [];
      for (const track of tracks) {
        const id = String(track.id);
        if (inhibited.has(id)) continue;
        const flight = flightOfTrack(track.id);
        const modeC = flight ? modeCFt(track) : null;
        if (!flight || !Number.isFinite(modeC)) continue;
        const t = targetOf(track, { missionData: md, convergenceAt });
        if (t.airborne === false) continue;
        let alert = t.courseTrue === null ? null : apm(t, modeC, flight);
        if (!alert && !inInhibitArea(t, flight)) {
          const fpm = Number.isFinite(track.verticalSpeed) ? track.verticalSpeed * 60 / M_PER_FT : null;
          const low = lowAltitudeOf(t, modeC, fpm, elevationAt, config.lowAltitude);
          if (low) alert = { id: `LA:${id}`, kind: 'LA', ...low, callsign: flight.callsign ?? null };
        }
        if (alert) out.push({ alert: { ...alert, tracks: [id], flights: [flight.id], audible: true }, flights: [flight.id] });
      }
      return out;
    },
    inhibitedTracks: () => [...inhibited],
    inhibitTrack(trackId, on) { if (on) inhibited.add(String(trackId)); else inhibited.delete(String(trackId)); },
    forget(liveIds) { for (const id of [...inhibited]) if (!liveIds.has(id)) inhibited.delete(id); },
  };
}

module.exports = { createLowAltitudeKind };
