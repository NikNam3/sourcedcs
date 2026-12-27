'use strict';

// Any refusal crc-sync answers, as one short line: the flight wire's, the airspace's, and the kept wires' (frequencies,
// OPS's filing, sign-on, alerts, radio links). The codes are crc-sync's src/flight/refusal.js, src/airspace/refusal.js and
// src/wire/refusals.js; tests/refusal-sentence.test.mjs fails when the server gains one this table lacks. It says what
// stood in the way, never what to do next. `by` is who may, `detail` the server's word or sentence.

const MAX = 60;

const who = (r) => [r.by ?? r.candidates ?? []].flat().join(' or ');
const naming = (text) => (r) => (r.detail ? `${text}: ${r.detail}` : text);
const always = (text) => () => text;

const WORDS = {
  STALE_FACT: always('changed meanwhile'),
  UNKNOWN_SUBJECT: always('no longer on your list'),
  SUBJECT_ENDED: always('this strip has ended'),
  UNKNOWN_FACT: always('not an entry here'),
  UNKNOWN_KIND: always('not an entry here'),
  BAD_TRANSITION: always('not possible in its present state'),
  BAD_ARGS: naming('not valid'),
  REPLACES_EARLIER: (r) => `replaces ${r.detail ?? 'an earlier one'}`,
  NOT_WRITER: (r) => (who(r) ? `${who(r)} may, not you` : 'not yours to write'),
  NOBODY_HOLDS_CONTROL: always('nobody holds control'),
  OFFERED_ACCEPT_FIRST: (r) => (who(r) ? `offered by ${who(r)}, not accepted yet` : 'offered, not accepted yet'),
  RECEIVER_APPROVAL_NEEDED: (r) => (who(r) ? `${who(r)} must approve: CW ${who(r)}` : 'the receiver must approve: CW'),
  UNKNOWN_TOKEN: naming('not an entry'),
  AMBIGUOUS_TOKEN: naming('means more than one thing'),
  UNKNOWN_POSITION: naming('no such position'),
  UNKNOWN_FIX: naming('no such fix'),
  UNKNOWN_AIRSPACE: naming('no such airspace'),
  AIRSPACE_COLD: (r) => r.detail ?? 'the airspace is cold',
  NO_PERMISSION_NEEDED: naming('needs no permission'),
  PILOT_UNABLE: always('the simulated pilot cannot do that'),
  CHOOSE: always('more than one fits'),
  NO_ROUTE: always('no handoff that way'),
  REQUEST_CLOSED: always('already answered'),
  NOT_ADDRESSEE: always('asked of another position'),
  NOT_PROPOSER: always('asked by another position'),
  LUAW_CONFLICT: always('an aircraft is cleared to land there'),
  LANDING_CONFLICT: always('an aircraft is lined up there'),
  LOW_APPROACH_OVER_LUAW: always('an aircraft is lined up there'),
  SECOND_LUAW: always('another aircraft is lined up there'),
  LUAW_NIGHT_INTERSECTION: always('not from an intersection at night'),
  LUAW_NOT_VISIBLE: always('that point cannot be seen from the tower'),
  LUAW_LC_COMBINED: always('local control is combined with another position'),
  RUNWAY_NOT_OPEN: always('the runway is not open'),
  NOT_RELEASED: always('not released'),
  SPEED_INSIDE_5NM: always('inside 5 miles final'),
  FREQ_CHANGE_RESTRICTED: always('no frequency change at this point'),
  OTP_NOT_IFR: always('not IFR'),
  OTP_CLASS_A: always('class A airspace'),
  SVFR_OUTSIDE_SURFACE_AREA: always('outside the surface area'),
  IN_A_HOLD: always('in a hold: give a fix, a route or a heading'),
  HOLD_NEEDS_EFC: always('EFC or NDE is missing'),
  RELEASE_NOT_STATED: always('the release is not stated'),
  SPEED_IN_HOLDING: always('in a hold'),
  NOT_UNDOABLE: always('nothing to undo'),
  UNDO_SUPERSEDED: always('changed since, not undone'),
  EFFECT_LOOP: always('server error, nothing changed'),
  NO_CREATE_GRANT: always('this position makes no strips'),
  CALLSIGN_IN_USE: always('callsign in use'),
  CODE_IN_USE: naming('code in use'),
  CODE_NOT_ASSIGNED: (r) => r.detail ?? 'not an assignable code',
  WINDOW_NO_ROOM: always('no room before the next window'),
  NEAR_COAST: always('land within 12 NM'),
  WINDOW_OVER: always('the window is over'),
  JETS_WAITING: (r) => `${r.detail ?? 'jets wait for it'}: add CFM`,
  NO_WINDOW_OPEN: always('no window is open for it'),
  SHIP_NOT_STEADY: always('the ship is not steady'),
  LANDING_AREA_IN_USE: always('the landing area is in use'),
  CATAPULTS_IN_USE: always('a catapult is launching across the landing area'),
  CASES_DO_NOT_MATCH: always('a Case III launch needs a Case III recovery'),
  DECK_IN_USE: (r) => `${r.detail ?? 'the deck is in use'}: add CFM`,
  SHIP_NOT_STEERED: always('nobody steers this ship from here'),
  STATION_TOO_NEAR: (r) => r.detail ?? 'too near another ship',
  SHIP_AIRCRAFT_EXISTS: naming('already at the ship'),
  CATAPULT_NOT_CLEAR: always('that catapult crosses the landing area'),
  DECK_NOT_WORKED: always('nobody works that deck here'),
  NO_ROOM_ON_DECK: (r) => (r.detail === 'off the deck' ? 'that is off the deck' : `no room there${r.detail ? `, ${r.detail} is too near` : ''}`),
  NO_ELEVATOR: always('no elevator is free'),
  LANDING_AREA_FOUL: naming('in the landing area'),
  NO_MARSHAL_ALTITUDE: always('no holding altitude yet'),
  NO_APPROACH_TIME: always('no approach time yet'),
  TANKER_NOT_SWEET: always('not a tanker with a working hose'),
  TANKER_GOING_HOME: always('the tanker is on its way down'),
  TANKER_EMPTY: always('the tanker has nothing to give'),
  HAWK_TOO_LATE: (r) => r.detail ?? 'too late for the tanker to be there',
  RECOVERY_CLOSING: always('the recovery is closing'),
  OPPOSITE_END_IN_USE: (r) => r.detail ?? 'the other end is in use',
  INTERNAL_ERROR: always('server error, nothing changed'),
  NOT_YOURS: (r) => (who(r) ? `${who(r)} may, not you` : 'not yours to change'),
  NOT_BOOKABLE: (r) => `${r.detail ?? 'it'} is never hot or cold`,
  ALREADY_HOT: naming('already hot'),
  BAD_BLOCK: (r) => r.detail ?? 'not a block',
  BAD_TIME: naming('time not possible'),
  BAD_WORD: naming('not understood'),
  NO_STRIP: naming('no strip'),
  CONFLICT: ({ conflict: c }) => (c ? `${c.block} booked ${c.start}–${c.end} ${c.callsigns.join(' ')}`.trimEnd() : 'already booked'),
  OVER: always('that booking is over'),
  SOT_UNAVAILABLE: always('no SOT answer, not changed'),
  SOT_REFUSED: (r) => r.detail ?? 'the SOT refused',
  VALIDATION_ERROR: (r) => r.detail ?? 'not valid',
  NOT_FOUND: (r) => r.detail ?? 'no longer there',
  NOT_HOLDING_POSITION: always('you do not work that position'),
  PERMISSION_DENIED: (r) => r.detail ?? 'your position may not',
  FREQUENCY_IN_USE: (r) => r.detail ?? 'a flight is on that frequency',
  NOT_ADJACENT: always('those sectors do not touch'),
  FACILITY_MISMATCH: always('another facility\'s'),
  MAY_NOT_FILE: always('your position files no plans'),
  UNKNOWN_STEREO: naming('no such stereo route'),
  STEREO_INACTIVE: naming('stereo route not in use'),
  NOT_CONNECTED: always('not connected'),
  CONNECTION_LOST: always('connection lost, no answer'),
};

/**
 * @param {{ code: string, detail?: string, by?: string|string[], candidates?: string[], conflict?: object }} refusal
 * @param {{ whole?: boolean }} [o] `whole`: never shortened, for a place with room for the server's whole sentence (a
 *   popup, a panel row); else at most 60 characters, the strip's line
 * @returns {string}
 */
export function refusalWords(refusal, { whole = false } = {}) {
  const text = (WORDS[refusal.code] ?? always('refused'))(refusal);
  return !whole && text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
}
