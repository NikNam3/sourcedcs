'use strict';

// Each field's official observation (docs/adr/0189, amended 2026-12-22): the live one (sim/field-observations.js) frozen
// at the moment it is made, with that time. The ATIS broadcasts it, so moving fog does not take a letter every minute.
// A new one is made
//   - at the routine time: every `atisObservationMin` minutes from midnight Zulu;
//   - when a special is due (FMH-1): the visibility passes 3, 2, 1 or 1/2 SM, the ceiling passes 3,000, 1,500, 1,000 or
//     500 ft, or a kind of weather starts or ends;
//   - for another mission, whose weather is another, in the same hour too.
// Kept in memory only: after a crc-sync restart the first one is of now. Ask it only while there is mission time and
// the live one can be reported (on-air.js): what it is asked for is held.

const VISIBILITY_LIMITS_SM = Object.freeze([3, 2, 1, 0.5]);
const CEILING_LIMITS_FT = Object.freeze([3000, 1500, 1000, 500]);
const MINUTE_MS = 60_000;

/** @returns {number} the start (mission ms) of the `minutes` observation slot `zuluMs` falls in */
function observationSlot(zuluMs, minutes) {
  const step = minutes * MINUTE_MS;
  return Math.floor(zuluMs / step) * step;
}

/** How many of `limits` lie above `value`: two values with the same count have no limit between them. */
const limitsAbove = (limits, value) => limits.filter(limit => value < limit).length;
const visibilityBand = ({ sm, less }) => limitsAbove(VISIBILITY_LIMITS_SM, less ? 0 : sm);
const ceilingBand = (sky) => limitsAbove(CEILING_LIMITS_FT, sky.ceilingFt ?? Infinity);
const kinds = (observation) => [...observation.presentWeather].sort().join();

/** Whether the weather went from `before` to `now` through a change that wants a special observation. */
function specialDue(before, now) {
  return visibilityBand(before.visibility) !== visibilityBand(now.visibility)
    || ceilingBand(before.sky) !== ceilingBand(now.sky)
    || kinds(before) !== kinds(now);
}

/**
 * @param {object} d
 * @param {{ of(icao): object|null }} d.observations the live ones
 * @param {{ atisObservationMin(icao): number }} d.directory
 * @param {() => string|null} d.missionId
 * @param {{ now(): number }} d.clock the mission's Zulu ms
 * @returns {{ of(icao): { observedAt: number, observation: object }|null }} the same object while no new one is due
 */
function createOfficialObservations({ observations, directory, missionId, clock }) {
  const byField = new Map(); // icao -> { missionId, official }

  function due(held, live, icao, now) {
    if (!held || held.missionId !== missionId()) return true;
    const { observedAt, observation } = held.official;
    // The mission clock is corrected back by a little now and then; only a real step back is another time.
    if (now < observedAt - MINUTE_MS) return true;
    const minutes = directory.atisObservationMin(icao);
    return observationSlot(now, minutes) > observationSlot(observedAt, minutes) || specialDue(observation, live);
  }

  return {
    of(icao) {
      const live = observations.of(icao);
      if (!live) return null;
      const now = clock.now();
      const held = byField.get(icao);
      if (!due(held, live, icao, now)) return held.official;
      const official = { observedAt: observationSlot(now, 1), observation: live };
      byField.set(icao, { missionId: missionId(), official });
      return official;
    },
  };
}

module.exports = { createOfficialObservations, observationSlot, specialDue };
