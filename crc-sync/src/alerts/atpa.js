'use strict';

// ATPA, the Automated Terminal Proximity Alert (STATE-MODEL-PLAN-S4-ALERTS Task 19; P/CG AUTOMATED TERMINAL PROXIMITY
// ALERT, JO 7110.65 5-5-4 g): on one final, the aircraft ordered from the threshold out; each follower against the one
// ahead of it: the required minimum (wake-minima.js: wake or radar, the larger) and, flying both at their ground
// speeds, the time the separation falls below it, up to the leader being over the threshold (where 5-5-4 g wants the
// minimum to exist). WARNING when that is now or within warningSec, CAUTION within cautionSec. Pure.

const { requiredNm } = require('./wake-minima.js');

// P/CG: the monitor cone turns yellow 45 seconds and orange 24 seconds before the predicted loss. QUOTED.
const ATPA = Object.freeze({ cautionSec: 45, warningSec: 24 });

/** @returns {number|null} seconds until the separation is below `req` (0: now), null if not before the leader lands */
function lossInSec(leader, follower, req) {
  const sep0 = follower.nm - leader.nm;
  if (sep0 < req) return 0;
  const closingKt = follower.gsKt - leader.gsKt;
  if (!(closingKt > 0) || !(leader.gsKt > 0)) return null;
  const t = ((sep0 - req) / closingKt) * 3600;
  return t <= (leader.nm / leader.gsKt) * 3600 ? t : null;
}

const levelOf = (t) => (t === null ? null : t <= ATPA.warningSec ? 'WARNING' : t <= ATPA.cautionSec ? 'CAUTION' : null);

/**
 * @param {{ trackId: string, nm: number, gsKt: number|null, cwt: string|null }[]} aligned the tracks on one final
 * @param {{ radarNm: number }} cfg alerting.json atpa
 * @returns {{ leader, follower, requiredNm, distanceNm, level: 'CAUTION'|'WARNING'|null }[]} the monitored pairs
 */
function atpaPairs(aligned, cfg) {
  const ordered = [...aligned].sort((a, b) => a.nm - b.nm);
  const out = [];
  for (let i = 1; i < ordered.length; i++) {
    const [leader, follower] = [ordered[i - 1], ordered[i]];
    const req = requiredNm(leader.cwt, follower.cwt, cfg.radarNm);
    if (req === null || !Number.isFinite(follower.gsKt) || !Number.isFinite(leader.gsKt)) continue;
    out.push({ leader: leader.trackId, follower: follower.trackId, requiredNm: req,
      distanceNm: Math.round((follower.nm - leader.nm) * 10) / 10, level: levelOf(lossInSec(leader, follower, req)) });
  }
  return out;
}

module.exports = { atpaPairs, ATPA };
