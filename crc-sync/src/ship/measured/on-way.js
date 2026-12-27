'use strict';

// How the jets on their way back keep their time and their distance, for MARSHAL's and the approach controllers' radar (docs/adr/0226).
// Pure; miles, minutes, knots, feet, degrees true.
//   lateMin(jet)     whole minutes off the approach time: one on its way down by when it left, one not at its holding point yet by how long it
//                    still flies there, never early; null when there is nothing to say
//     jet { state, approachAt, commencedAt, now, rangeNm, bearingDeg, kt, hold: { bearingDeg, nm } | null }
//   rejoinNm(place)  how far out on the final bearing one in the bolter pattern counts: { behindNm, acrossM }
//   gapsOf(jets)     between each and the one ahead of it on the final bearing: [{ aheadId, id, nm, atNm, isTight }], the nearest first
//     jets [{ id, behindNm, altFt }]

const MINUTE_MS = 60_000, RAD = Math.PI / 180;
const SLOWEST_KT = 250;     // it circles: the way across the ground says nothing
const M_PER_NM = 1852;
const TURNS_NM = 4, ABEAM_M = 2.2 * M_PER_NM;   // it turns downwind and back 4 NM from her, 2.2 NM abeam (CV NATOPS 6.4.8)
const SLOWER = 0.54;        // miles closed on the final bearing for a mile in the pattern
const APART_NM = 8;         // farther apart is no question of spacing
/** The least miles behind the one ahead by where the one behind is, and the height that serves as well (CV NATOPS 4.3.1, 4.3.2). */
const LEAST = Object.freeze([{ beyond: 12, nm: 3, ft: 1000 }, { beyond: 5, nm: 2, ft: 800 }, { beyond: -Infinity, nm: 1.5, ft: 800 }]);

function lateMin({ state, approachAt, commencedAt, now, rangeNm, bearingDeg, kt, hold }) {
  if (approachAt === null) return null;
  if (state === 'COMMENCED') return commencedAt === null ? null : Math.round((commencedAt - approachAt) / MINUTE_MS);
  if (state !== 'CHECKED_IN' || !hold) return null;
  const off = (bearingDeg - hold.bearingDeg) * RAD;
  const nm = Math.sqrt(Math.max(0, rangeNm ** 2 + hold.nm ** 2 - 2 * rangeNm * hold.nm * Math.cos(off)));
  return Math.max(0, Math.round((now - approachAt) / MINUTE_MS + nm / Math.max(SLOWEST_KT, kt) * 60));
}

function gapsOf(jets) {
  const line = [...jets].sort((a, b) => a.behindNm - b.behindNm);
  return line.slice(1).map((jet, i) => {
    const ahead = line[i], nm = Math.round((jet.behindNm - ahead.behindNm) * 10) / 10, least = LEAST.find(l => jet.behindNm > l.beyond);
    return { aheadId: ahead.id, id: jet.id, nm, atNm: (jet.behindNm + ahead.behindNm) / 2, isTight: nm < least.nm && Math.abs(jet.altFt - ahead.altFt) < least.ft };
  }).filter(g => g.nm <= APART_NM);
}

/** Where on the final bearing one that goes round again would be if it were there already: as far out as it takes to be back on it. */
function rejoinNm({ behindNm, acrossM }) {
  const isDownwind = Math.abs(acrossM) > ABEAM_M / 2, turn = Math.PI * ABEAM_M / 2 / M_PER_NM;
  const upwind = Math.max(0, TURNS_NM + behindNm) + turn + 2 * TURNS_NM + turn, downwind = Math.max(0, TURNS_NM - behindNm) + turn;
  const left = isDownwind ? downwind : upwind;
  return Math.round((TURNS_NM + left * SLOWER) * 10) / 10;
}

module.exports = { lateMin, gapsOf, rejoinNm };
