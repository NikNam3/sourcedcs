'use strict';

// The refusals of the flight machines (docs/wip/DES-STATE-MODEL.md §5-§7; STATE-MODEL-PLAN-S1 Task 1). A transition,
// a writer rule, an effect or the engine answers a refusal instead of a new fact; nothing is applied. The list is
// closed: a new code is added here and in tests/flight-kit.test.mjs together, nowhere else.

const CODES = [
  // the engine (DES §5.1 versions, §5.9 life)
  'STALE_FACT', 'UNKNOWN_SUBJECT', 'SUBJECT_ENDED', 'UNKNOWN_FACT', 'UNKNOWN_KIND', 'BAD_TRANSITION', 'BAD_ARGS',
  // a line: an action that takes back an earlier one of it (H290)
  'REPLACES_EARLIER',
  // authority and handoffs (DES §5.2 control, §5.6, H205)
  'NOT_WRITER', 'NOBODY_HOLDS_CONTROL', 'OFFERED_ACCEPT_FIRST', 'RECEIVER_APPROVAL_NEEDED',
  // the grammar (DES §5.7, §7)
  'UNKNOWN_TOKEN', 'AMBIGUOUS_TOKEN', 'UNKNOWN_POSITION', 'UNKNOWN_FIX',
  // routes and choices: never a first match (DES §2 anti-goals)
  'CHOOSE', 'NO_ROUTE', 'TOO_FAR_AHEAD', 'OTHER_AIRSPACE_NEXT',
  // requests (DES §5.4)
  'REQUEST_CLOSED', 'NOT_ADDRESSEE', 'NOT_PROPOSER',
  // the runway (3-9-4, 3-10-5, 3-10-10, 3-3-2)
  'LUAW_CONFLICT', 'LUAW_LC_COMBINED', 'LANDING_CONFLICT', 'LOW_APPROACH_OVER_LUAW', 'SECOND_LUAW', 'LUAW_NIGHT_INTERSECTION', 'LUAW_NOT_VISIBLE',
  'RUNWAY_NOT_OPEN',
  // the runway in use (3-5-1; ADR 0189): one direction on a pavement at a time
  'OPPOSITE_END_IN_USE',
  // handed or sent to ground control in the air (3-1-3)
  'STILL_AIRBORNE',
  // the release (P/CG HOLD FOR RELEASE, 4-3-4 f; ruling M18)
  'NOT_RELEASED',
  // instructions (5-7-1 c 4, c 3, 4-7-4, 7-3-1, 7-5-1, 4-6-1 c, 4-3-4 a)
  'SPEED_INSIDE_5NM', 'FREQ_CHANGE_RESTRICTED', 'OTP_NOT_IFR', 'OTP_CLASS_A', 'SVFR_OUTSIDE_SURFACE_AREA', 'HOLD_NEEDS_EFC',
  'RELEASE_NOT_STATED', 'SPEED_IN_HOLDING', 'IN_A_HOLD',
  // due regard (1-2-1): over land or the territorial sea
  'NEAR_COAST',
  // undo and the effect depth guard (DES §5.3, §7)
  'NOT_UNDOABLE', 'UNDO_SUPERSEDED', 'EFFECT_LOOP',
  // making a flight (DES §5.1, S1 `create`; local: one ACTIVE record per callsign)
  'NO_CREATE_GRANT', 'CALLSIGN_IN_USE',
  // permission to enter an airspace (DES-AIRSPACE §3.3; 9-3-1)
  'UNKNOWN_AIRSPACE', 'AIRSPACE_COLD', 'NO_PERMISSION_NEEDED',
  // beacon codes (ADR 0175 §7: a code another flight holds, questions.md Q35; one a controller never assigns, 5-2-3..5-2-6)
  'CODE_IN_USE', 'CODE_NOT_ASSIGNED',
  // a ship's air plan and deck (CV NATOPS 5.2, 6.5, 4.2; ship/windows.js)
  'WINDOW_NO_ROOM', 'WINDOW_OVER', 'JETS_WAITING', 'NO_WINDOW_OPEN', 'SHIP_NOT_STEADY', 'LANDING_AREA_IN_USE', 'CATAPULTS_IN_USE', 'CASES_DO_NOT_MATCH',
  // who steers her and where her escorts stand (facts/place/ship-order.js; ADR 0224)
  'DECK_IN_USE', 'SHIP_NOT_STEERED', 'STATION_TOO_NEAR',
  // one record for each aircraft at a ship (ship-aircraft/change.js; ADR 0220)
  'SHIP_AIRCRAFT_EXISTS',
  // its launch and its way back (CV NATOPS 6.2, 6.4, 6.5; facts/ship-aircraft/)
  'CATAPULT_NOT_CLEAR', 'CATAPULT_BLOCKED', 'NO_MARSHAL_ALTITUDE', 'NO_APPROACH_TIME', 'RECOVERY_CLOSING',
  // its recovery tanker (CV NATOPS 6.10; relations/tanking.js)
  'TANKER_NOT_SWEET', 'TANKER_EMPTY', 'TANKER_GOING_HOME', 'HAWK_TOO_LATE',
  // its cold jets on deck (facts/place/deck-jets.js; ADR 0227)
  'DECK_NOT_WORKED', 'NO_ROOM_ON_DECK', 'NO_ELEVATOR', 'LANDING_AREA_FOUL',
  // no simulated pilot can do it (pilot-word.js; ADR 0214)
  'PILOT_UNABLE',
  // "say again" to a pilot who has said nothing on this frequency (P/CG SAY AGAIN; voices/repeats.js)
  'NOTHING_SAID',
  // what its approach clearance lacks: HI or LO (4-8-1 a 1 b), a chart crc-sync has (ADR 0216)
  'SAY_HI_OR_LO', 'NO_CHART',
  // its aircraft is not landed on that end now (traffic/landing-ends.js; ADR 0218); `runwayEnd` which
  'UNABLE_RUNWAY',
  // no line of the field leads over that taxi route for an aircraft moved on our word (surface.js; ADR 0221)
  'UNABLE_TAXI',
  // that parking place is taken, too small or none, or it has not landed (surface.js; ADR 0221)
  'UNABLE_STAND',
];

/** code -> code, frozen: name a refusal as REFUSALS.X or by its string through refuse(). */
const REFUSALS = Object.freeze(Object.fromEntries(CODES.map(c => [c, c])));

/**
 * A refusal: `{ refusal: code, ...extra }` (extra: `detail`, `by`, `candidates`, ...).
 * @param {string} code one of REFUSALS
 * @param {object} [extra]
 * @returns {{ refusal: string }}
 * @throws on a code not in REFUSALS, or an `extra` that names its own `refusal` (a programming error, never an answer)
 */
function refuse(code, extra) {
  if (!Object.hasOwn(REFUSALS, code)) throw new Error(`refuse: unknown refusal code ${code}`);
  if (extra && Object.hasOwn(extra, 'refusal')) throw new Error(`refuse ${code}: extra may not carry its own refusal`);
  return { refusal: code, ...extra };
}

/** @returns {boolean} true when `x` is a refusal with a known code. */
function isRefusal(x) {
  return x !== null && typeof x === 'object' && typeof x.refusal === 'string' && Object.hasOwn(REFUSALS, x.refusal);
}

module.exports = { REFUSALS, refuse, isRefusal };
