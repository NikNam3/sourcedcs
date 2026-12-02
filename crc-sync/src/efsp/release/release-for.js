'use strict';

// The release a departure has right now (docs/adr/0174, DES-RELEASE-2 §3.3): the inputs of release-gate.js's
// effectiveRelease, read off the Positions, the runway and the release store. What the takeoff gate (nla.js, through
// facility rules' `releaseFor`) and the wire stamp (`strip.release`, wire/frames.js) both read, so the two never disagree.

const { resolveRunwayForStrip } = require('../runway-status');
const { effectiveRelease } = require('./release-gate');

// A DEPARTURE Strip carries a release while it is on the ground (departure.js groundStates): once DEPARTED it has gone.
const ON_THE_GROUND = new Set(['PROPOSED', 'PENDING_CLEARANCE', 'CLEARED', 'READY', 'TAXI', 'RUNWAY_QUEUE', 'LUAW']);

/**
 * @param {object} deps
 * @param {ReturnType<import('./release-position').createReleasePositions>} deps.releasePositions
 * @param {() => import('./release-store').ReleaseStore|null} deps.releaseStore read when asked
 */
function createReleaseFor({ releasePositions, releaseStore }) {
  /** The runway end the flight departs from (its rack, its 8A, the active end), or null when none resolves. */
  function runwayEndOf(strip, flightData, runwayView) {
    const r = resolveRunwayForStrip(strip, flightData, runwayView);
    return r ? r.end : null;
  }

  /**
   * The switch that applies: the end's, or when no end resolves, the field's most restrictive (ON_REQ if any end is),
   * so an unknown runway never releases a flight a known one would hold (RELEASE2-PLAN-S decision 5).
   */
  function modeFor(airfield, end) {
    const store = releaseStore();
    if (!store || !airfield) return 'AUTO';
    if (end) return store.modeOf(airfield.airportIcao, end);
    return Object.values(store.modesOf(airfield.airportIcao, airfield.runwayEnds)).includes('ON_REQ') ? 'ON_REQ' : 'AUTO';
  }

  /**
   * The stamp for a DEPARTURE Strip on the ground at `facilityId`, null for any other.
   * @returns {ReturnType<typeof effectiveRelease>|null}
   */
  function releaseFor(facilityId, strip, flightData, now, runwayView) {
    if (!strip || strip.stripType !== 'DEPARTURE' || !ON_THE_GROUND.has(strip.state)) return null;
    const airfield = releasePositions.airfieldOf(facilityId);
    const store = releaseStore();
    return effectiveRelease({
      selfHeld: releasePositions.selfHeld(facilityId, strip),
      flightData,
      mode: modeFor(airfield, runwayEndOf(strip, flightData, runwayView)),
      request: store && strip.flightDataId ? store.get(strip.flightDataId) : null,
      now,
    });
  }

  return { releaseFor, runwayEndOf, modeFor };
}

module.exports = { createReleaseFor, ON_THE_GROUND };
