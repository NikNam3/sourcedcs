'use strict';

// The departure release a flight has, and what it lets through at the takeoff clearance (docs/adr/0174, DES-RELEASE-2
// §3.3, §3.5, §3.6; JO 7110.65 para 4-3-4). Pure: the caller says whether one controller holds the tower and the release
// Position, which switch the flight's runway has and which request is open; this module only decides.
//
// The effective release, first match (§3.3):
//   1. one controller would clear it for takeoff and also holds the release Position   -> RELEASED, source SELF;
//   2. a departure answer on the flight data (RELEASED, HOLD_FOR_RELEASE, RELEASE_TIME) -> that answer, source ANSWER;
//   3. CD's own time (EDCT, then call for release, para 4-3-4 d, e)                     -> its window, source CD;
//   4. the runway's switch: AUTO -> RELEASED (the standing release); ON_REQ -> RELEASE_REQUIRED.
// Derived, never stamped: a hat move, a switch change or a runway change is never stale.
//
// The stamp is what the wire carries as `strip.release` (docs/wip/RELEASE2-PLAN-S.md, "The wire").

const RELEASE_ANSWERS = Object.freeze(['RELEASED', 'HOLD_FOR_RELEASE', 'RELEASE_TIME']); // flight-data-store.js DEPARTURE_RELEASE_STATES
const MODES = Object.freeze(['AUTO', 'ON_REQ']);
const OPEN_REQUEST_STATES = Object.freeze(['OPEN', 'HOLD']);

const WINDOWS = {
  EDCT:             { startKey: 'edctWindowStartUtc',           endKey: 'edctWindowEndUtc',           label: 'EDCT' },
  CALL_FOR_RELEASE: { startKey: 'callForReleaseWindowStartUtc', endKey: 'callForReleaseWindowEndUtc', label: 'call-for-release' },
};

/**
 * @param {{selfHeld:boolean, flightData:object|null, mode:'AUTO'|'ON_REQ', request:object|null, now:number}} args
 * @returns {{state:string, source:'SELF'|'ANSWER'|'CD'|'AUTO'|'ON_REQ', releaseTimeUtc:number|null, voidTimeUtc:number|null,
 *   expectDelayMin:number|null, by:{facilityId:string, positionId:string}|null, requested:boolean, void:boolean, revoked:boolean}}
 */
function effectiveRelease({ selfHeld, flightData, mode, request, now }) {
  const a = (flightData && flightData.assigned) || {};
  const stamp = (state, source, extra = {}) => ({
    state, source, releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, by: null,
    requested: !!request && OPEN_REQUEST_STATES.includes(request.state),
    void: false, revoked: !!(request && request.revoked), ...extra,
  });
  if (selfHeld) return stamp('RELEASED', 'SELF', { requested: false, revoked: false });
  if (RELEASE_ANSWERS.includes(a.departureRelease)) {
    const voidTimeUtc = Number.isFinite(a.voidTimeUtc) ? a.voidTimeUtc : null;
    return stamp(a.departureRelease, 'ANSWER', {
      releaseTimeUtc: Number.isFinite(a.releaseTimeUtc) ? a.releaseTimeUtc : null,
      voidTimeUtc,
      expectDelayMin: Number.isInteger(a.expectDelayMin) ? a.expectDelayMin : null,
      by: a.releaseAnsweredBy || null,
      void: voidTimeUtc !== null && now >= voidTimeUtc,
    });
  }
  if (Number.isFinite(a.edctTimeUtc)) return stamp('EDCT', 'CD');
  if (Number.isFinite(a.callForReleaseTimeUtc)) return stamp('CALL_FOR_RELEASE', 'CD');
  if (mode === 'ON_REQ') return stamp('RELEASE_REQUIRED', 'ON_REQ');
  return stamp('RELEASED', 'AUTO');
}

/** Whether the flight may be cleared for takeoff with no click on a release: released and not void. */
function isReleased(stamp) {
  return !!stamp && (stamp.state === 'RELEASED' || stamp.state === 'RELEASE_TIME') && !stamp.void;
}

/**
 * Why CLEARED FOR TAKEOFF is refused, or null (§3.6: release time, the EDCT and call-for-release windows, void).
 * @returns {{reason:'RELEASE_REQUIRED'|'RELEASE_VOID'|'NLA_INHIBITED', detail:string}|null}
 */
function takeoffRefusal(stamp, flightData, now) {
  if (!stamp) return null;
  const a = (flightData && flightData.assigned) || {};
  switch (stamp.state) {
    case 'RELEASE_TIME':
      if (stamp.releaseTimeUtc !== null && now < stamp.releaseTimeUtc) return { reason: 'NLA_INHIBITED', detail: 'release time not reached' };
      return stamp.void ? { reason: 'RELEASE_VOID', detail: 'release void, request a new one' } : null;
    case 'RELEASED':
      return stamp.void ? { reason: 'RELEASE_VOID', detail: 'release void, request a new one' } : null;
    case 'HOLD_FOR_RELEASE': {
      const who = stamp.by && stamp.by.positionId ? ` by ${stamp.by.positionId}` : '';
      const delay = stamp.expectDelayMin !== null ? `, expect ${stamp.expectDelayMin} min` : '';
      return { reason: 'RELEASE_REQUIRED', detail: `held for release${who}${delay}` };
    }
    case 'EDCT':
    case 'CALL_FOR_RELEASE': {
      const w = WINDOWS[stamp.state];
      const opensAt = a[w.startKey];
      const closesAt = a[w.endKey];
      if (Number.isFinite(opensAt) && now < opensAt) return { reason: 'NLA_INHIBITED', detail: `${w.label} window is not open yet` };
      if (Number.isFinite(closesAt) && now > closesAt) return { reason: 'NLA_INHIBITED', detail: `${w.label} window has passed — a new slot is needed` };
      return null;
    }
    case 'RELEASE_REQUIRED':
      return { reason: 'RELEASE_REQUIRED', detail: stamp.requested ? 'release requested, no answer yet' : 'release required' };
    default:
      return null;
  }
}

/** A stable text for change detection (nla-status-monitor.js). */
function releaseKey(stamp) {
  if (!stamp) return '-';
  const by = stamp.by ? `${stamp.by.facilityId}/${stamp.by.positionId}` : '';
  return [stamp.state, stamp.source, stamp.releaseTimeUtc, stamp.voidTimeUtc, stamp.expectDelayMin, by, stamp.requested, stamp.void, stamp.revoked].join(':');
}

module.exports = { effectiveRelease, takeoffRefusal, isReleased, releaseKey, RELEASE_ANSWERS, MODES, OPEN_REQUEST_STATES };
