'use strict';

// What a typed word stands for, as a tooltip on the word (STATE-MODEL-PLAN-S3 Task 7). The words are crc-sync's grammar
// (src/flight/grammar/), most of them TBL 2-3-10 to 2-3-12's. A name for the word, never the phraseology or a rule.

const NOTES = {
  CAF: 'cleared as filed', CLR: 'cleared via a route', A: 'cleared to the airport', F: 'cleared to a fix', REL: 'released', HOLD: 'hold for release, delay in minutes',
  HO: 'handoff', PU: 'pick up control', FC: 'contact, with the handoff', MON: 'monitor, with the handoff', CI: 'on my frequency',
  MINFUEL: 'minimum fuel', PAN: 'urgency', MAYDAY: 'distress', NORM: 'emergency over',
  DCT: 'direct', RTE: 'route', RH: 'runway heading', RON: 'resume own navigation', H: 'hold', IN: 'in an area',
  ILS: 'ILS approach', PA: 'precision approach', SA: 'surveillance approach', VA: 'visual approach', CT: 'contact approach', TA: 'TACAN approach',
  RNAV: 'RNAV approach', GPS: 'GPS approach', NDB: 'NDB approach', VR: 'VOR approach', BC: 'back course approach', FMS: 'FMS approach',
  CXA: 'cancel approach clearance', MA: 'missed approach', CO: 'climb out',
  PAT: 'enter the pattern', GA: 'go around', CL: 'closed traffic', RP: 'report passing', RX: 'report crossing',
  RC: 'radar contact', RTERM: 'radar service terminated',
  IFR: 'IFR', SVFR: 'special VFR', VFR: 'VFR', CXL: 'cancel IFR', INIT: 'reported initial',
  RNS: 'resume normal speed', CR: 'cross a fix at an altitude',
  TX: 'taxi', HS: 'hold short', LUAW: 'line up and wait', CTO: 'cleared for takeoff', CXT: 'cancel takeoff clearance', AB: 'airborne',
  L: 'cleared to land', TG: 'cleared touch-and-go', SG: 'cleared stop-and-go', LA: 'cleared low approach', OPT: 'cleared for the option',
  CONT: 'continue', LND: 'landed', PRK: 'parked',
  CVIA: 'climb via', DVIA: 'descend via', OTP: 'VFR-on-top',
  FF: 'flight following', CLC: 'class C service', CLB: 'class B service', RST: 'radar service terminated, VFR', ROS: 'remain outside and stand by',
  PO: 'point out', MARSA: 'MARSA with', MT: 'MARSA terminated', FORM: 'formation with', SPLIT: 'split the formation', VS: 'visual separation from',
  FLW: 'follow', PART: 'may be in this airspace', XVS: 'visual separation ended', XFLW: 'no longer following', XPART: 'no longer in this airspace',
  UN: 'unable', SB: 'stand by',
  RQD: 'releases required', AUTO: 'automatic release', OPEN: 'runway open', CLSD: 'runway closed', WORKS: 'suspended, works', INSP: 'suspended, inspection',
};

/** Words with a number in them. */
const PATTERNS = [
  [/^\d{3}$/, 'altitude'], [/^B(\d{6})?$/, 'altitude block'], [/^CRZ(\d{3})?$/, 'cruise'], [/^CVIA\d{3}$/, NOTES.CVIA], [/^DVIA\d{3}$/, NOTES.DVIA],
  [/^OTP\d{3}$/, NOTES.OTP], [/^VFRC(\d{3})?$/, 'VFR climb or descent'], [/^PD(\d{3})?$/, 'pilot\'s discretion'], [/^EXP(\d{3})?$/, 'expect altitude'],
  [/^S(\d{3}[+-]?)?$/, 'speed'], [/^M(\d{2}[+-]?)?$/, 'Mach number'],
  [/^TL(\d{3})?$/, 'turn left heading'], [/^TR(\d{3})?$/, 'turn right heading'], [/^FH(\d{3})?$/, 'fly heading'],
  [/^#(\d{1,2})?$/, 'sequence number'], [/^REL@(\d{4})?$/, 'released at a time'], [/^V(\d{4})?$/, 'clearance void time'],
];

/** @param {string} text a typed entry or an offered word @returns {string} '' when it is none */
export function wordNote(text) {
  const [word] = text.trim().split(' ');
  return (Object.hasOwn(NOTES, word) ? NOTES[word] : PATTERNS.find(([re]) => re.test(word))?.[1]) ?? '';
}
