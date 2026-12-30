'use strict';

// What a typed word stands for, as a tooltip on the word, and what it is found by when typed in plain English
// (STATE-MODEL-PLAN-S3 Task 7; command-line-model.js matchWords). The words are crc-sync's grammar (src/flight/grammar/),
// most of them TBL 2-3-10 to 2-3-12's. A name for the word, never the phraseology or a rule.

const APPROACHES = {
  ILS: 'ILS approach', LOC: 'localizer approach', PA: 'precision approach', SA: 'surveillance approach', VA: 'visual approach', CT: 'contact approach', TAC: 'TACAN approach',
  RNAV: 'RNAV approach', GPS: 'GPS approach', NDB: 'NDB approach', VR: 'VOR approach', BC: 'back course approach', FMS: 'FMS approach',
};
const LEGS = ['UPWIND', 'CROSSWIND', 'DOWNWIND', 'BASE', 'FINAL', 'INITIAL', 'BREAK', 'HIGHKEY', 'LOWKEY'];
const each = (words, note) => Object.fromEntries(words.map(w => [w, note(w)]));

const NOTES = {
  C: 'cleared as filed', REL: 'released', VOID: 'release void time',
  HO: 'handoff', PU: 'pick up control', FC: 'contact, with the handoff', MON: 'monitor, with the handoff', CI: 'on my frequency',
  MINFUEL: 'minimum fuel', PAN: 'urgency', MAYDAY: 'distress', 'X MINFUEL': 'minimum fuel over', 'X PAN': 'urgency over', 'X MAYDAY': 'distress over',
  DCT: 'direct', VIA: 'route', RH: 'runway heading', RON: 'resume own navigation', H: 'hold',
  ...APPROACHES, ...each(Object.keys(APPROACHES).map(a => `X ${a}`), w => `cancel ${APPROACHES[w.slice(2)]}`),
  HI: 'high procedure of the chart', LO: 'low procedure of the chart',
  MA: 'missed approach', CO: 'climb out',
  ...each(LEGS, () => 'pattern leg'), GA: 'go around', CL: 'closed traffic', R: 'report',
  RC: 'radar contact', 'X RC': 'radar service terminated',
  IFR: 'IFR', SVFR: 'special VFR', 'X SVFR': 'special VFR over', 'X IFR': 'cancel IFR', INIT: 'reported initial',
  'X S': 'resume normal speed', E: 'expect altitude', BD: 'begin descent', 'X E': 'altitude no longer expected', 'X ALT': 'resume appropriate VFR altitudes',
  T: 'taxi', HS: 'hold short', CR: 'cross', HP: 'hold position', 'X HP': 'continue taxiing', W: 'line up and wait', TO: 'cleared for takeoff', 'X TO': 'cancel takeoff clearance', AB: 'airborne',
  LD: 'cleared to land', TG: 'cleared touch-and-go', SG: 'cleared stop-and-go', LA: 'cleared low approach', OPT: 'cleared for the option',
  CONT: 'continue', LND: 'landed', PRK: 'parked',
  CRZ: 'cruise', SID: 'climb via', STAR: 'descend via', OTP: 'VFR-on-top', VFRC: 'VFR climb or descent', PD: 'pilot\'s discretion',
  DUE: 'proceeds with due regard', 'X DUE': 'with ATC again', MRAD: 'marshal radial', 'X MRAD': 'marshal radial follows the ship',
  DRAD: 'departure radial', 'X DRAD': 'no departure radial', DIV: 'divert field', 'X DIV': 'no divert field any more',
  HELM: 'steer by hand', 'X HELM': 'the planner steers again', STN: 'escort station', GUARD: 'plane guard', 'X GUARD': 'no plane guard',
  SAVE: 'keep this formation', 'X SAVE': 'delete the kept formation',
  FF: 'flight following', 'X FF': 'radar service terminated, VFR', ROS: 'remain outside and stand by', 'X ROS': 'may enter after all',
  PO: 'point out', MARSA: 'MARSA with', 'X MARSA': 'MARSA terminated', FORM: 'formation with', 'X FORM': 'split the formation',
  VS: 'visual separation from', 'X VS': 'visual separation ended', FLW: 'follow', 'X FLW': 'no longer following',
  ENT: 'may enter the airspace', 'X ENT': 'may no longer enter it',
  UN: 'unable', SB: 'stand by', SAY: 'say again',
  HFR: 'releases required', 'X HFR': 'automatic release', OPEN: 'runway open', CLSD: 'runway closed', WORKS: 'suspended, works', INSP: 'suspended, inspection',
  USE: 'runway in use', ARR: 'arrival runway', DEP: 'departure runway', 'X USE': 'runway out of use',
  TDZE: 'touchdown zone elevation', TCH: 'threshold crossing height', DH: 'decision height', GPA: 'glidepath angle',
  'X TDZE': 'TDZE from the file', 'X TCH': 'TCH from the file', 'X DH': 'DH from the file', 'X GPA': 'GPA from the file',
  WIN: 'new launch or recovery window', CHG: 'move or resize the window', CLOSE: 'close the window early', 'X WIN': 'take the window out',
  TOW: 'jet towed to a place', TOWSTOP: 'its tow is over', TURN: 'jet turned on the spot', LOWER: 'jet below', RAISE: 'jet up from the hangar', AWAY: 'jet off the deck at once',
  SPARE: 'a spare jet', DOWN: 'a broken jet', 'X SPARE': 'no spare any more', 'X DOWN': 'not broken any more', RESPOT: 'set the deck for a launch or a recovery', DECK: 'who moves the jets: AUTO or HAND', LIGHTS: 'deck lights, by themselves or by hand',
  PREP: 'prepare the landing area', RDY: 'landing area ready', FOUL: 'landing area foul, minutes', MINWIND: 'least wind down the landing area',
  CASE: 'Case of the recovery', LCASE: 'Case of the launch', DELTA: 'everybody waits longer, minutes', LCH: 'catapult launches', SEC: 'catapult secured',
  LINK: 'flies as that flight', 'X LINK': 'flies as no flight', SIDE: 'side number', CS: 'callsign', LIST: 'on the launch list',
  'X LIST': 'off the launch list', EVT: 'launch event', ORD: 'place in the launch order', CAT: 'launches from that catapult',
  HOLD: 'the others launch first', 'X HOLD': 'launches in its turn again', UP: 'up and ready', DOWN: 'not ready',
  TAXI: 'told to taxi to its catapult', POPEYE: 'in cloud at the top of its climb', ONTOP: 'above the clouds', KILO: 'ready for its mission',
  SWEET: 'identified as friendly', CKIN: 'checked in, fuel in thousands', FUEL: 'fuel in thousands of pounds', EAT: 'approach time',
  ESTB: 'established in the holding pattern', COMM: 'commencing the approach', 'X COMM': 'back to the holding pattern', WO: 'wave off',
  SPIN: 'climbs and goes round again', ZONE: "cleared into the ship's zone", HOOKUP: 'touch and goes', HOOKDN: 'arrested landing',
  AGAIN: 'lands and launches again', 'X AGAIN': 'lands and stays', BINGO: 'goes to its divert field',
  TKR: 'sent to the tanker', 'X TKR': 'not sent to the tanker any more', HAWK: 'the tanker is sent to it', SOUR: 'its hose does not work',
};

/** Entries whose meaning the head alone does not tell, and the values. */
const PATTERNS = [
  [/^USE [A-Z]+$/, 'runway in use, with the approach in use'], [/^ARR [A-Z]+$/, 'arrival runway, with the approach in use'], [/^C VIA( |$)/, 'cleared via a route'], [/^C (?!REL|HFR|VOID)./, 'cleared to'], [/^REL @/, 'released at a time'], [/^HFR ./, 'held for release'], [/^HFR $/, 'held for release'],
  [/^\d{3}[AB]? @/, 'cross a fix at an altitude'], [/^\d{3}$/, 'altitude'], [/^\d{3}B\d{3}$/, 'altitude block'],
  [/^S\d{3}[+-]?$/, 'speed'], [/^M\d{2}[+-]?$/, 'Mach number'], [/^#\d{1,2}$/, 'sequence number'],
  [/^L\d{3}( |$)/, 'turn left heading'], [/^R\d{3}( |$)/, 'turn right heading'], [/^H\d{3}( |$)/, 'fly heading'],
  [/^C (REL|VOID)( |$)/, 'cleared and released'], [/^C HFR( |$)/, 'cleared, held for release'],
];
/** The letter a value starts with, offered to be typed on. */
const STARTS = { L: 'turn left heading', R: 'turn right heading', H: 'fly heading', S: 'speed', M: 'Mach number', '#': 'sequence number' };
/** A name alone, by the fact it writes. */
const NAMES = { lateral: 'direct', frequency: NOTES.FC };

const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

/**
 * @param {string} text a typed entry or an offered word
 * @param {{ open?: boolean, fact?: string, note?: string }} [word] of an offered one: whether it is typed on, the fact it writes, its own note
 * @returns {string} '' when it is none
 */
export function wordNote(text, { open = false, fact, note } = {}) {
  if (note) return note;
  const [head] = /^(X )?[^ ]*/.exec(text);
  return (open ? own(STARTS, text) : undefined) ?? PATTERNS.find(([re]) => re.test(text))?.[1] ?? own(NOTES, head) ?? own(NAMES, fact) ?? '';
}
