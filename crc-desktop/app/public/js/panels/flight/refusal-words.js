'use strict';

// A refusal of the flight or the airspace wire as one short line (crc-sync src/flight/refusal.js and src/airspace/refusal.js have the
// codes; a change of an area can be refused with either's). It says what stood in the way, never what to do next. `by` is who may, `detail` the word that was not
// understood; both come from the server.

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
  HOLD_NEEDS_EFC: always('EFC or NDE is missing'),
  RELEASE_NOT_STATED: always('the release is not stated'),
  SPEED_IN_HOLDING: always('in a hold'),
  NOT_UNDOABLE: always('nothing to undo'),
  UNDO_SUPERSEDED: always('changed since, not undone'),
  EFFECT_LOOP: always('server error, nothing changed'),
  NO_CREATE_GRANT: always('this position makes no strips'),
  CALLSIGN_IN_USE: always('callsign in use'),
  CODE_IN_USE: always('code in use'),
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
  SOT_UNAVAILABLE: always('no airspace data now, not changed'),
  SOT_REFUSED: (r) => r.detail ?? 'refused',
  NOT_CONNECTED: always('not connected'),
  CONNECTION_LOST: always('connection lost, no answer'),
};

/** @param {{ code: string, detail?: string, by?: string|string[], candidates?: string[], conflict?: object }} refusal @returns {string} at most 60 characters */
export function refusalWords(refusal) {
  const text = (WORDS[refusal.code] ?? always('refused'))(refusal);
  return text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
}
