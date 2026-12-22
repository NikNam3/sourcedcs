'use strict';

// ATPA as an alert kind (STATE-MODEL-PLAN-S4-ALERTS Task 19): per runway end, the airborne tracks on its final
// (track-geometry.js finalNm) within atpa.volumeNm and not more than atpa.aboveGlidepathFt above a 3° path from the
// threshold (its field's elevation from the mission's airports; unknown: not monitored), each with its CWT (aircraft-cwt.js) by its flight's aircraft type,
// else by the DCS type's designator; atpa.js's pairs with a level become `ATPA:<leader>:<follower>:<level>` (a new
// level is a new alert), shown at the follower's track control. A follower with no flight is shown nowhere. No sound
// (STARS's ATPA has none).

const { finalNm } = require('../flight-runtime/track-geometry.js');
const { designatorFor } = require('../aircraft/aircraft-data.js');
const { cwtOf } = require('../aircraft/aircraft-cwt.js');
const { targetOf } = require('./target.js');
const { footprintElevationM } = require('../surveillance/airborne.js');

const M_PER_FT = 0.3048;
const FT_PER_NM = 6076.12;
const TAN_3 = Math.tan((3 * Math.PI) / 180); // the volume's shape, the usual glidepath; ends without one too
const { atpaPairs } = require('./atpa.js');

/**
 * @param {{ directory, flightOfTrack: (trackId) => object|null, missionData: () => object|null,
 *   convergenceAt: (lat, lon) => number|null, config: { volumeNm: number, radarNm: number, aboveGlidepathFt: number } }} deps
 */
function createAtpaKind({ directory, flightOfTrack, missionData, convergenceAt, config }) {
  const ends = directory.fieldIds().flatMap(f => directory.endsOfField(f));
  const typeOf = (track) => flightOfTrack(track.id)?.aircraft?.type ?? designatorFor(track.type ?? '') ?? null;

  return {
    find(tracks) {
      const md = missionData();
      const targets = tracks.map(track => ({ track, t: targetOf(track, { missionData: md, convergenceAt }) }))
        .filter(({ t }) => t.airborne !== false && t.courseTrue !== null);
      const out = [];
      for (const end of ends) {
        const elevM = footprintElevationM(directory.endGeometry(end).threshold, md);
        if (elevM === null) continue;
        const aligned = [];
        for (const { track, t } of targets) {
          const nm = finalNm(directory, t, t.courseTrue, end);
          const aboveFt = Number.isFinite(track.alt) ? (track.alt - elevM) / M_PER_FT : null;
          if (nm === null || nm > config.volumeNm || aboveFt === null || aboveFt > nm * FT_PER_NM * TAN_3 + config.aboveGlidepathFt) continue;
          aligned.push({ trackId: t.trackId, nm, gsKt: t.groundSpeedKt, cwt: cwtOf(typeOf(track)) });
        }
        for (const p of atpaPairs(aligned, config)) {
          const follower = p.level && flightOfTrack(p.follower);
          if (!follower) continue;
          out.push({ alert: { id: `ATPA:${p.leader}:${p.follower}:${p.level}`, kind: 'ATPA', end, leader: p.leader, follower: p.follower,
            distanceNm: p.distanceNm, requiredNm: p.requiredNm, level: p.level, tracks: [p.leader, p.follower], flights: [follower.id],
            audible: false, callsign: follower.callsign ?? null }, flights: [follower.id] });
        }
      }
      return out;
    },
  };
}

module.exports = { createAtpaKind };
