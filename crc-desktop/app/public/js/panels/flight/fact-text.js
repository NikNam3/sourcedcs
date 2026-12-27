'use strict';

// A flight's facts as the words a strip shows (STATE-MODEL-PLAN-S3 Task 7; docs/wip/DES-STATE-MODEL.md §6.1). Text only:
// what a fact means, who may write it and what follows from it is the server's. The words are the ones a controller
// types (crc-sync src/flight/grammar/), so what stands on the strip is what was entered. The states and values are
// crc-sync's src/flight/facts/. What is not the normal case and is no field of its own is in strip-marks.js.

export const threes = (n) => String(n).padStart(3, '0');
/** A mission time as `hhmm` (UTC, the in-game Zulu). */
export const zulu = (ms) => new Date(ms).toISOString().slice(11, 16).replace(':', '');
/** `LTAG/05` as `05`: the strip's field is the controller's own or stands in the route line. */
export const endName = (id) => (id ? id.split('/').pop() : '');
const words = (...parts) => parts.filter(p => p || p === 0).join(' ');

const LANDING = { FULL_STOP: 'LD', TOUCH_AND_GO: 'TG', STOP_AND_GO: 'SG', LOW_APPROACH: 'LA', OPTION: 'OPT' };

const SURFACE = {
  TAXIING: (v) => words(v.held && 'HP', 'T', ...(v.taxiRoute ?? []), ...(v.crossing ?? []).map(e => `CR ${endName(e)}`), ...v.holdShort.map(endName), v.stand && `PRK ${v.stand}`),
  HOLDING_SHORT: (v) => words(v.held && 'HP', 'HS', endName(v.runwayEnd)),
  LUAW: (v) => words('W', endName(v.runwayEnd), v.intersection && `@${v.intersection}`),
  CLEARED_FOR_TAKEOFF: (v) => words('TO', endName(v.runwayEnd), v.intersection && `@${v.intersection}`),
  CLEARED_TO_LAND: (v) => words(LANDING[v.landingType], endName(v.runwayEnd), v.restrictedLowApproach && 'RSTR'),
  AIRBORNE: (v) => (v.continue ? words('CONT', endName(v.runwayEnd)) : ''),
  LANDED: (v) => words('LND', endName(v.runwayEnd)),
};

const cleared = (v) => (v.asFiled ? 'C' : 'C VIA');
const voidTime = (v) => v.voidAt && `VOID ${zulu(v.voidAt)}`;

const CLEARANCE = {
  CLEARED: cleared,
  HOLD_FOR_RELEASE: (v) => words(cleared(v), 'HFR', v.expectedDelay && `${v.expectedDelay}M`),
  RELEASED: (v) => words(cleared(v), v.releaseAt ? `REL @${zulu(v.releaseAt)}` : 'REL', voidTime(v)),
  VOID_PASSED: (v) => words(cleared(v), voidTime(v)),
};

const alt = (v) => (v.alt === null ? '' : threes(v.alt));

const VERTICAL = {
  ASSIGNED: alt,
  BLOCK: (v) => `${threes(v.lo)}B${threes(v.hi)}`,
  CRUISE: (v) => words('CRZ', alt(v)),
  CLIMB_VIA: (v) => words('SID', alt(v)),
  DESCEND_VIA: (v) => words('STAR', alt(v)),
  VFR_ON_TOP: (v) => words('OTP', alt(v)),
  VFR_CLIMB_DESCENT: (v) => words('VFRC', alt(v)),
  PILOT_DISCRETION: (v) => words('PD', alt(v)),
  GLIDEPATH: () => 'GP',
};

const CROSSING = { AT: '', AT_OR_ABOVE: 'A', AT_OR_BELOW: 'B' };

/** When an altitude is to be expected: at a fix, at a time, or minutes after departure. */
function expectedAt(at) {
  if (!at) return '';
  if (at.atFix) return `@${at.atFix}`;
  return at.atTime ? `@${zulu(at.atTime)}` : `${at.afterDepartureMin}M`;
}

const crossingText = ({ alt: level, mode, fix }, gap = '') => `${threes(level)}${CROSSING[mode]}${gap}@${fix}`;
/** The levels the flight is to cross fixes at, `120A@KEMER`. */
export const crossingTexts = (record) => record.facts.vertical.values.crossings.map(c => crossingText(c));

function verticalText({ state, values: v }) {
  return words(VERTICAL[state](v), ...v.crossings.map(c => crossingText(c, ' ')),
    v.expectAlt && words('E', threes(v.expectAlt), expectedAt(v.expectAt)));
}

function speedText({ state, values: v }) {
  if (state !== 'ASSIGNED') return '';
  return `${v.kt ? `S${v.kt}` : `M${String(Math.round(v.mach * 100)).padStart(2, '0')}`}${v.mod ?? ''}${v.untilFinalNm ? ` @${v.untilFinalNm}` : ''}`;
}

function headingText(v) {
  if (v.heading === null || v.heading === 'RH') return v.heading ?? '';
  return `${v.instruction?.turn ?? 'H'}${threes(v.heading)}`;
}

function holdText({ fix, dir, legNm, legMin, turns, efc, noDelay }) {
  return words('H', fix, dir, legNm && `${legNm}NM`, legMin && `${legMin}M`, turns === 'L' && 'L', efc ? `EFC ${zulu(efc)}` : noDelay && 'NDE');
}

function approachText(a) {
  const way = a.straightIn ? 'SI' : a.circling ? 'CIR' : a.sidestep ? 'SS' : '';
  return words(a.start, a.type, endName(a.runwayEnd), way, a.maintainUntilEstablished && threes(a.maintainUntilEstablished));
}

const climbOutText = (v) => words('CO', v.instruction?.text);

// The columns of the lists on the map (scope-lists/flight-columns.js).
const STATUS = { TAXIING: 'TAXI', HOLDING_SHORT: 'HS', LUAW: 'LUAW', CLEARED_FOR_TAKEOFF: 'T/O', AIRBORNE: 'AIR' };
/** How far a departure is, and the order of the states, the furthest first. */
export const statusText = (record) => STATUS[record.facts.surface.state] ?? '';
export const statusRank = (record) => -Object.keys(STATUS).indexOf(record.facts.surface.state);
const RELEASE = { HOLD_FOR_RELEASE: 'HFR', RELEASED: 'REL', VOID_PASSED: 'VOID' };
/** Its release on the ground; `REQ` while it is asked of this controller. */
export const releaseText = ({ facts: { surface, clearance } }, isAsked) => (surface.state === 'AIRBORNE' ? '' : isAsked ? 'REQ' : RELEASE[clearance.state] ?? '');
export const runwayText = ({ facts: { surface, lateral } }) => endName(surface.values.runwayEnd ?? surface.values.holdShort[0] ?? lateral.values.approach?.runwayEnd);
export const approachTypeText = ({ facts: { lateral } }) => lateral.values.approach?.type ?? '';
const RULES = { IFR: 'I', VFR: 'V', SVFR: 'S' };
export const rulesText = (record) => RULES[record.facts.rules.state] ?? '';

const LATERAL = {
  ROUTE: (v) => (v.instruction?.kind === 'direct' ? `DCT ${v.instruction.fix}` : ''),
  DIRECT: (v) => `DCT ${v.fix}`,
  VECTORED: headingText,
  HOLDING: (v) => holdText(v.hold),
  APPROACH_CLEARED: (v) => words(approachText(v.approach), v.instruction?.kind === 'climbOut' && climbOutText(v)),
  MISSED_APPROACH: (v) => words('MA', endName(v.approach?.runwayEnd)),
  CLIMB_OUT: climbOutText,
};

const lateralText = ({ state, values }) => LATERAL[state](values);

const TEXT = {
  rules: ({ state }) => (state === 'IFR' ? '' : state),
  surface: ({ state, values }) => SURFACE[state]?.(values) ?? '',
  clearance: ({ state, values }) => CLEARANCE[state]?.(values) ?? '',
  vertical: verticalText,
  speed: speedText,
  lateral: lateralText,
};

/** @returns {string} the fact as strip text, '' when there is nothing to say */
/**
 * ERAM field B (STATE-MODEL-PLAN-S4-ALERTS Task 8; research §5.3): the assigned altitude, crc-sync's character
 * (`record.altMark`, src/flight-runtime/wire/altitude-mark.js) and the reported Mode C hundreds of the data block.
 * `C` alone when it conforms; `XXXX` when this scope has no Mode C of it; `VFR/` with what it reports for one nobody assigned an altitude.
 * @param {string} assigned the vertical fact's text
 * @param {string|null} mark
 * @param {string} reported '240', '' when this scope's data block has no Mode C
 */
export function altFieldText(assigned, mark, reported) {
  if (!mark) return assigned;
  if (mark === 'VFR/') return assigned || (reported ? `VFR/${reported}` : 'VFR');
  if (!assigned) return '';
  if (mark === 'C') return `${assigned}C`;
  if (mark === 'XXXX' || !reported) return `${assigned}XXXX`;
  return `${assigned}${mark}${reported}`;
}

export function factText(fact, record) { return TEXT[fact]?.(record.facts[fact]) ?? ''; }

const ON_GROUND = ['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'LANDED'];

/** Only an IFR flight has a clearance field: a VFR one gets none, and one given to it makes it IFR (4-2-8), which is typed. */
export const hasClearance = (record) => record.facts.rules.state === 'IFR';

/** On the ground: which of the fields a strip has room for (the clearance, or the speed). */
export const onGround = (record) => ON_GROUND.includes(record.facts.surface.state);

/** The filed departure time while the flight has not moved, `P1430`. */
export function proposedText(record) {
  const at = record.filed?.eobtMission;
  return at && record.facts.surface.state === 'PARKED' ? `P${zulu(at)}` : '';
}

/** What was said last about where to go, in front of the route. */
export function instructionText(record) { return lateralText(record.facts.lateral); }

const splitRoute = (text) => (text ?? '').split(/\s+/).filter(w => w && w !== 'DCT');

/** The cleared route's words without the airports: what the flight flies, else what it was cleared, else what it filed. */
export function routeWords(record) {
  const flown = record.facts.lateral.values.route;
  const { route: clearedRoute, destination } = record.facts.clearance.values;
  if (flown.length) return flown;
  if (clearedRoute?.length) return clearedRoute;
  const ends = [record.filed?.departure, record.filed?.destination, destination];
  return splitRoute(record.filed?.route).filter(w => !ends.includes(w));
}

/** On an approach or going around it flies that, and its route no longer: the route line then says from and to only. */
const onProcedure = ({ facts: { lateral } }) => ['APPROACH_CLEARED', 'MISSED_APPROACH'].includes(lateral.state);

/** The route line: from, the way, to. */
export function routeText(record) {
  const { destination } = record.facts.clearance.values;
  return words(record.filed?.departure, record.facts.lateral.values.sid, ...(onProcedure(record) ? [] : routeWords(record)), destination ?? record.filed?.destination);
}

/**
 * What the fact said before its last change, for the strip to strike out; null when it said nothing, or when that change
 * was an undo (the value is back, nothing was replaced).
 * @param {object[]} items the strip's history, oldest first
 */
export function previousText(fact, record, items) {
  for (let i = items.length - 1; i >= 0; i--) {
    const change = items[i].changes.find(c => c.ref.type === 'fact' && c.ref.subjectId === record.id && c.ref.fact === fact);
    if (!change) continue;
    if (items[i].cause?.undo !== undefined || !change.from) return null;
    const before = TEXT[fact](change.from);
    return before && before !== factText(fact, record) ? before : null;
  }
  return null;
}
