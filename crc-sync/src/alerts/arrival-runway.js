'use strict';

// ARV, the arrival runway alert (STATE-MODEL-PLAN-S4-ALERTS Task 14; STARS, TC-17-61's "wrong runway"): a flight whose
// landing clearance (surface CLEARED_TO_LAND) or approach clearance (lateral APPROACH_CLEARED) names end E, lined up
// (track-geometry.js finalNm: within 30° of the end's heading, inside its cone) with another end, of any field, within
// config.volumeNm, and not lined up with E. `RWY` in line 0. Shown at the flight's track control and at the LC
// Positions of the fields of both ends; audible.

const { finalNm } = require('../flight-runtime/track-geometry.js');
const { ROLES } = require('../efsp/authority/roles.js');
const { targetOf } = require('./target.js');

/** The end the flight is cleared to land on, else the end of its approach clearance, else null. */
function clearedEnd(flight) {
  const s = flight.facts.surface;
  if (s?.state === 'CLEARED_TO_LAND' && s.values?.runwayEnd) return s.values.runwayEnd;
  const l = flight.facts.lateral;
  return (l?.state === 'APPROACH_CLEARED' && l.values?.approach?.runwayEnd) || null;
}

/**
 * @param {object} deps
 * @param {object} deps.directory fieldIds, endsOfField, endGeometry, fieldOf, positionsWithRole, fieldsOf
 * @param {(trackId) => object|null} deps.flightOfTrack the bound ACTIVE flight (flight-runtime adapters identity)
 * @param {() => object|null} deps.missionData
 * @param {(lat, lon) => number|null} deps.convergenceAt
 * @param {{ volumeNm: number }} deps.config alerting.json arrivalRunway
 */
function createArrivalRunwayKind({ directory, flightOfTrack, missionData, convergenceAt, config }) {
  const ends = directory.fieldIds().flatMap(f => directory.endsOfField(f));
  const lcOf = (field) => directory.positionsWithRole(ROLES.LC).filter(p => directory.fieldsOf(p).includes(field));
  return {
    find(tracks) {
      const md = missionData();
      const out = [];
      for (const track of tracks) {
        const flight = flightOfTrack(track.id);
        const end = flight ? clearedEnd(flight) : null;
        if (!end) continue;
        const t = targetOf(track, { missionData: md, convergenceAt });
        if (t.airborne === false || t.courseTrue === null || finalNm(directory, t, t.courseTrue, end) !== null) continue;
        const aligned = ends.find(e => e !== end && (finalNm(directory, t, t.courseTrue, e) ?? Infinity) <= config.volumeNm);
        if (!aligned) continue;
        const positions = new Set([...lcOf(directory.fieldOf(end)), ...lcOf(directory.fieldOf(aligned))]);
        out.push({
          alert: { id: `ARV:${flight.id}`, kind: 'ARV', tracks: [t.trackId], flights: [flight.id], audible: true,
            callsign: flight.callsign ?? null, cleared: end, aligned },
          flights: [flight.id], positions,
        });
      }
      return out;
    },
  };
}

module.exports = { createArrivalRunwayKind, clearedEnd };
