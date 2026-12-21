'use strict';

// Who an alert is shown to (docs/adr/0147, H176; lifted from conflict-alert.js). An alert is shown only at ATC Positions
// with track control of one of its flights (flight-runtime/adapters/track-control.js: the holder, both ends of a
// transfer until it is accepted); everyone else is shown nothing. JO 7110.65BB para 5-14-6 is written from the working
// controller's side ("If another controller is involved in the alert, initiate coordination"). A kind may narrow it
// further (MCI: the Facility's base altitude and inhibit) with its own `shownAt`. A kind that is a facility's own
// surveillance names its Positions (`positions`, the runway safety logic's: the field's LC), shown there besides track
// control.

/**
 * @param {object} deps
 * @param {(positionId:string) => boolean} [deps.isAtcPosition] absent: every Position is (tests)
 * @param {(flightId:string) => {facilityId:string, positionId:string}[]} [deps.trackControlOf] absent: every ATC
 *   Position is shown every alert (tests of the geometry)
 */
function createAudience({ isAtcPosition = null, trackControlOf = null } = {}) {
  /**
   * @param {{flights:string[], positions?:Set<string>, shownAt?:(p:object)=>boolean}} meta the alert's flights, the
   *   Positions its kind names, and its kind's own narrowing
   * @param {{facilityId:string, positionId:string}} p
   */
  function shownAt(meta, p) {
    if (!meta || !p) return false;
    if (isAtcPosition && !isAtcPosition(p.positionId)) return false;
    const named = !!meta.positions && meta.positions.has(p.positionId);
    if (meta.positions && !trackControlOf && !named) return false;
    if (trackControlOf && !named) {
      const controls = (meta.flights || []).some(f => (trackControlOf(f) || []).some(c => c.positionId === p.positionId && c.facilityId === p.facilityId));
      if (!controls) return false;
    }
    return meta.shownAt ? meta.shownAt(p) : true;
  }
  return { shownAt, isAtc: (positionId) => !isAtcPosition || isAtcPosition(positionId) };
}

module.exports = { createAudience };
