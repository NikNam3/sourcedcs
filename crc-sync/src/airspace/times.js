'use strict';

// Bookings are real time, controllers read and type mission time (ADR 0079; docs/wip/DES-AIRSPACE.md §3.1). The conversion is
// plan-time.js's; here it is bound to both clocks' now.

const { toMissionMs, toRealMs, toMissionHhmm } = require('../flight-runtime/plans/plan-time.js');
const { hhmmToMs } = require('../flight/grammar/time.js');

/**
 * @param {{ missionNow: number, realNow: number }} now
 * @returns {{ realNow: number, toReal(missionMs): number, toMission(realMs): number, hhmm(realMs): string, typed(text, nearRealMs): number|null }} `typed` reads `1845` or `@1845` as
 *   the instant nearest the one it stands for, in real ms; null for no time
 */
function timesAt({ missionNow, realNow }) {
  const toReal = (missionMs) => toRealMs(missionMs, realNow, missionNow);
  const toMission = (realMs) => toMissionMs(realMs, realNow, missionNow);
  return {
    realNow,
    toReal,
    toMission,
    hhmm: (realMs) => toMissionHhmm(realMs, realNow, missionNow),
    typed(text, nearRealMs) {
      const ms = hhmmToMs(text.trim().replace(/^@/, ''), toMission(nearRealMs));
      return ms === null ? null : toReal(ms);
    },
  };
}

module.exports = { timesAt };
