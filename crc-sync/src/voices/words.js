'use strict';

// The names and numbers in a pilot's call (docs/adr/0196), in capitals as spoken.js has them. Pure.
//   an altitude        2-4-17 b, c: "ONE SEVEN THOUSAND NINER HUNDRED", from the transition altitude up "FLIGHT LEVEL TWO SEVEN FIVE"
//   heading, time      2-4-17 f, d: three digits, four digits
//   speed, Mach        2-4-17 h, i: "TWO FIVE ZERO KNOTS", "MACH POINT SIX FOUR"
//   a frequency        2-4-17 g: "ONE TWO ZERO POINT THREE", nothing behind the second decimal
//   an identification  2-4-20: the telephony name, or the word it is (a military callsign, "MAULER"), the digits one by one (its note allows that for airlines too, whose number is
//                      otherwise said in pairs), "HEAVY" or "SUPER"
//   a fix, an airway   2-5-1, 2-5-2: a name that can be said as a word is one, anything else goes letter by letter
//   a runway           2-4-17 k: "RUNWAY TWO THREE", "RUNWAY ONE EIGHT LEFT"
//   an airport         4-2-1 b 1: by its name
//   a Position         2-4-19: the Facility's name and what it is

const { PHONETIC, digits, spokenHeight, asSentence } = require('../spoken.js');
const { ROLES } = require('../facility/roles.js');

const FUNCTIONS = Object.freeze({
  [ROLES.CTR]: 'CENTER', [ROLES.AP]: 'APPROACH', [ROLES.LC]: 'TOWER', [ROLES.GC]: 'GROUND', [ROLES.CD]: 'CLEARANCE DELIVERY',
});
const WEIGHTS = Object.freeze({ H: ' HEAVY', J: ' SUPER' });
const WORD_RE = /^(?=.*[AEIOUY])[A-Z]{4,}$/;

/** Letter by letter and digit by digit; other characters are left out. */
const spelled = (text) => [...text.toUpperCase()].map(c => PHONETIC[c] ?? (/\d/.test(c) ? digits(c) : null)).filter(Boolean).join(' ');

const spokenName = (name) => name.toUpperCase().split(' ').map(w => (WORD_RE.test(w) ? w : spelled(w))).join(' ');

/** An airport's name as DCS has it, "Beirut-Rafic Hariri" or "H4". */
const spokenPlace = (name) => name.toUpperCase().split(/[\s-]+/).map(w => (/^[A-Z'.]{2,}$/.test(w) ? w : spelled(w))).join(' ');

const SIDES = Object.freeze({ L: ' LEFT', R: ' RIGHT', C: ' CENTER' });
/** @param {string} end `LTAG/05` */
function spokenRunway(end) {
  const [, number, side] = /(\d+)([LRC]?)$/.exec(end);
  return `RUNWAY ${digits(number)}${SIDES[side] ?? ''}`;
}

/** A number as it stands: "ONE ZERO", "SEVEN POINT FIVE". */
const spokenNumber = (n) => String(n).split('.').map(digits).join(' POINT ');

/** @param {number} hundreds an altitude in hundreds of feet  @param {number} transitionAltFt the theater's */
const spokenAltitude = (hundreds, transitionAltFt) => (hundreds * 100 >= transitionAltFt
  ? `FLIGHT LEVEL ${digits(String(hundreds).padStart(3, '0'))}` : spokenHeight(hundreds * 100));

const spokenHeading = (deg) => digits(String(deg).padStart(3, '0'));

/** Mission ms as the four digits of the Zulu time. */
function spokenTime(ms) {
  const d = new Date(ms);
  return digits(`${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}`);
}

function spokenSpeed({ kt, mach }) {
  if (kt !== null) return `${digits(kt)} KNOTS`;
  const [whole, part] = mach.toFixed(2).split('.');
  return `MACH ${whole === '0' ? '' : `${digits(whole)} `}POINT ${digits(part)}`;
}

function spokenFrequency(mhz) {
  const [whole, part] = mhz.toFixed(3).slice(0, -1).split('.');
  return `${digits(whole)} POINT ${digits(part.replace(/0$/, ''))}`;
}

/** @param {{ callsign: string, aircraft: { wake: string|null } }} flight  @param {Record<string, string>} telephony prefix -> name */
function spokenCallsign({ callsign, aircraft }, telephony) {
  const [, prefix, rest] = /^([A-Z]*)(.*)$/.exec(callsign.toUpperCase());
  const name = telephony[prefix]?.toUpperCase() ?? spokenName(prefix);
  return `${name} ${spelled(rest)}`.trim() + (WEIGHTS[aircraft.wake] ?? '');
}

/** @param {{ facilityId: string, role: string|null }} at  @param {Record<string, string>} facilities id -> name, where it is not the id */
/** `isDeparting`: an approach control is the departure control of a flight that leaves (P/CG DEPARTURE CONTROL). */
const spokenPosition = ({ facilityId, role, isDeparting = false }, facilities) =>
  [(facilities[facilityId] ?? facilityId).toUpperCase(), isDeparting && role === ROLES.AP ? 'DEPARTURE' : FUNCTIONS[role]].filter(Boolean).join(' ');

module.exports = { spelled, spokenRunway, spokenName, spokenPlace, spokenNumber, spokenAltitude, spokenHeading, spokenTime, spokenSpeed, spokenFrequency, spokenCallsign, spokenPosition, asSentence };
