'use strict';

// crc-sync owns the mission clock (crc-sync/src/mission-clock.js, docs/adr/
// 0079): it reads the SOT's sim.time, already Zulu, and sends `game-time`
// { zuluMs, source, reason } after every read. This side only advances it in
// real time between messages — there is no offset, and no clock arithmetic,
// here.
//
// missionNow() is the client's one answer to "what time is it" for anything a
// controller reads as a time of day (a booking window, how long an exchange
// has waited). Before the first message it is the wall clock, which is also
// what the server answers before the SOT does. MISSION_HELD (DCS paused, ADR
// 0129) is not advanced: a paused game clock does not move. A WALL clock
// carries crc-sync's reason, an UPPER_SNAKE code the topbar shows in words.

let _missionAnchorWallMs = null; // Date.now() when the last game-time arrived
let _missionAnchorZuluMs = null; // what it said
let _missionClockSource  = 'WALL';
let _missionClockReason  = null;

export function updateGameTime(msg) {
  if (!Number.isFinite(msg.zuluMs)) return;
  _missionAnchorWallMs = Date.now();
  _missionAnchorZuluMs = msg.zuluMs;
  _missionClockSource  = msg.source || 'WALL';
  _missionClockReason  = _missionClockSource === 'WALL' && typeof msg.reason === 'string' ? msg.reason : null;
}

export function missionNow() {
  if (_missionAnchorZuluMs === null) return Date.now();
  if (_missionClockSource === 'MISSION_HELD') return _missionAnchorZuluMs;
  return _missionAnchorZuluMs + (Date.now() - _missionAnchorWallMs);
}

export function hasMissionTime() { return _missionAnchorZuluMs !== null; }
export function missionClockSource() { return _missionClockSource; }
export function missionClockReason() { return _missionClockReason; }

const REASON_TEXT = {
  NO_DCS: 'DCS not connected',
  NO_SAMPLE: 'no mission time from DCS yet',
  UNKNOWN_THEATER: 'no theater data in the source of truth',
  UNREACHABLE: 'source of truth unreachable',
  NOT_CONFIGURED: 'source of truth not configured',
  UNAUTHORIZED: 'source of truth refused the key',
  FORBIDDEN: 'not allowed by the source of truth',
  UNKNOWN_ITEM: 'source of truth has no sim time',
  BAD_RESPONSE: 'bad answer from the source of truth',
};

/** Why the clock is WALL, in short plain words; a code this list does not know, as itself; null for none. */
export function clockReasonText(reason) {
  if (!reason) return null;
  return Object.hasOwn(REASON_TEXT, reason) ? REASON_TEXT[reason] : reason;
}

/** The topbar clock's title while it shows real UTC. */
export function wallClockTitle(reason) {
  const words = clockReasonText(reason);
  return words ? `Not mission time — showing real UTC (${words})` : 'Not mission time — showing real UTC';
}
