'use strict';

// The quiet words at a strip's end and the texts of its request button (STATE-MODEL-PLAN-S3 Task 7; docs/wip/
// DES-STATE-MODEL.md §6.1, §5.4). A mark is there only for what is not the normal case: grey (`quiet`) for something
// to know, amber (`attn`) for something that waits or is missing, red (`bad`) for an emergency or lost radio. A normal
// flight the hat itself controls has none.

import { zulu } from './fact-text.js';

const mark = (text, tone, tip) => ({ text, tone, tip });
const quiet = (text, tip) => mark(text, 'quiet', tip);

const EMERGENCY = {
  MINIMUM_FUEL: mark('MIN FUEL', 'attn', 'minimum fuel'),
  URGENCY: mark('PAN', 'bad', 'urgency'),
  DISTRESS: mark('MAYDAY', 'bad', 'distress'),
};
// The flight's emergency fact as the STARS line-0 text (TC-17-61): EM red for distress and urgency, MF yellow.
const SCOPE_MARK = { DISTRESS: 'EM', URGENCY: 'EM', MINIMUM_FUEL: 'MF' };

/** 'EM', 'MF' or '' for a flight's facts (atc-scope.js's line 0). */
export function scopeMarkOf(facts) { return SCOPE_MARK[facts?.emergency?.state] ?? ''; }

// Flown by eye, for a label behind the callsign; a flight under IFR has none.
const RULES_MARK = { VFR: 'V', SVFR: 'V' };

/** 'V' or '' for a flight's facts. */
export const rulesMarkOf = (facts) => RULES_MARK[facts?.rules?.state] ?? '';

const RADAR = {
  CONTACT_LOST: mark('RADAR LOST', 'attn', 'radar contact lost'),
  TERMINATED: quiet('X RC', 'radar service terminated'),
};
const SERVICE = {
  FLIGHT_FOLLOWING: quiet('FF', 'flight following'),
};
const PLAN_NOTE = {
  CHANGED: mark('PLAN CHANGED', 'attn', 'the filed plan changed after this strip was made'),
  CANCELLED: mark('PLAN CXLD', 'attn', 'the filed plan was cancelled'),
};

/** Of a flight in a bay of several sectors: whose it is, and whose frequency it is on when that is another's. */
export function sectorTip({ facts: { frequency } }, hat) {
  const on = frequency.values.position;
  return on && on !== hat ? `${hat}, on the frequency of ${on}` : hat;
}

/** When control moves, as the controller typed or the facility file says it; '' for at the accept. */
export function triggerText(trigger) {
  if (!trigger) return '';
  if (typeof trigger === 'string') return trigger.replaceAll('_', ' ');
  if (trigger.atFix) return `@${trigger.atFix}`;
  if (trigger.atTime) return `@${zulu(trigger.atTime)}`;
  if (trigger.atAltFt) return `@${String(Math.round(trigger.atAltFt / 100)).padStart(3, '0')}`;
  return `${trigger.onFinalNm} NM FINAL`;
}

function controlMark({ state, values: v }, hats, askedHere) {
  if (state === 'NONE') return mark('NOBODY', 'attn', 'nobody holds control');
  if (state === 'TRANSFER_AGREED') {
    const to = v.receiving.position ?? v.receiving.outside;
    return quiet([v.holder, '▸', to, triggerText(v.trigger)].filter(Boolean).join(' '), 'handoff accepted, control not moved yet');
  }
  return hats.includes(v.holder) || askedHere ? null : quiet(v.holder, 'holds control');
}

function frequencyMark({ state, values: v }, hats) {
  if (state === 'LOST') return mark('NO COMMS', 'bad', 'no radio contact');
  return state === 'SENT' && !hats.includes(v.position) ? quiet(`→ ${v.position ?? v.outside}`, 'sent there, not called in yet') : null;
}

function patternMarks({ state, values: v }) {
  return [
    state === 'GO_AROUND' && quiet('GA', 'going around'),
    state === 'CLOSED_TRAFFIC' && quiet('CL', 'closed traffic'),
    v.leg && quiet(v.leg, 'in the pattern'),
    v.seq && quiet(`#${v.seq}`, 'landing sequence'),
    ...v.reports.map(r => quiet(r, 'report requested')),
  ];
}

/** A request one of these hats made or sees, waiting at another Position. */
function askedMark(r) {
  const what = r.fact === 'control' ? ['▸', 'handoff offered, not accepted yet']
    : r.relation?.kind === 'pointOut' ? ['PO?', 'point out, not answered yet']
      : r.fact === 'clearance' ? ['REL?', 'release requested, not answered yet'] : ['?', 'asked, not answered yet'];
  return quiet(`${what[0]} ${r.to}${r.state === 'STANDING_BY' ? ' SB' : ''}`, what[1]);
}

const RELATIONS = {
  marsa: ['MARSA', 'MARSA with'],
  visualSep: ['VS', 'visual separation from'],
  follow: ['FLW', 'following'],
  formation: ['FORM', 'formation with'],
  tanking: ['TKR', 'refuels with'],
};

function relationMark(r, flightId, nameOf) {
  const own = r.parties.find(p => p.flightId === flightId);
  if (r.kind === 'pointOut') {
    return r.state === 'APPROVED' ? quiet(`PO ${r.parties.find(p => p.role === 'receiver').positionId}`, 'point out approved') : null;
  }
  if (r.kind === 'airspaceEntry') return null;   // the AIRSPACE panel shows it, not the strip (H299)
  if (r.kind === 'follow' && own?.role !== 'follower') return null;
  const [word, tip] = RELATIONS[r.kind];
  const others = r.parties.filter(p => p.flightId && p.flightId !== flightId).map(p => nameOf(p.flightId)).filter(Boolean).join(' ');
  return quiet([word, others].filter(Boolean).join(' '), [tip, others].filter(Boolean).join(' '));
}

/**
 * @param {object} record a flight
 * @param {string[]} hats the Positions of the bay this strip is drawn in
 * @param {{ requests: object[], relations: object[], nameOf: (flightId: string) => string|null }} around the strip's open
 *   requests and relations; `nameOf` answers null for a flight this session does not see
 * @returns {{ text: string, tone: 'quiet'|'attn'|'bad', tip: string }[]}
 */
/** ERAM's airspace probe (crc-sync alerts/airspace-probe.js; 9-3-2): `R2501 4 MIN`, amber, on the holder's strip. */
const probeMark = (p) => (p ? mark(`${p.airspace} ${p.minutes} MIN`, 'attn', 'active airspace ahead, no permission (9-3-2)') : null);

export function marksOf(record, hats, { requests, relations, nameOf }) {
  const F = record.facts;
  return [
    EMERGENCY[F.emergency.state],
    frequencyMark({ state: F.frequency.state, values: F.frequency.values }, hats),
    RADAR[F.radarId.state],
    PLAN_NOTE[record.planNote],
    probeMark(record.probe),
    controlMark(F.control, hats, requests.some(r => hats.includes(r.to) && r.fact === 'control')),
    ...requests.filter(r => !hats.includes(r.to)).map(askedMark),
    F.plan.state === 'AWAITING_CANCEL' && quiet('IFR OPEN', 'landed, the IFR plan is not cancelled yet'),
    SERVICE[F.vfrService.state],
    F.dueRegard.state === 'DUE_REGARD' && quiet('DUE', 'proceeds with due regard, nobody separates it'),
    F.vfrService.values.remainOutside && quiet('ROS', 'told to remain outside'),
    ...patternMarks(F.pattern),
    ...relations.map(r => relationMark(r, record.id, nameOf)),
  ].filter(Boolean);
}

/** A field that waits: held for release, or the void time passed. */
export const fieldTone = (fact, record) => (fact === 'clearance' && ['HOLD_FOR_RELEASE', 'VOID_PASSED'].includes(record.facts.clearance.state) ? 'attn' : '');

/** The one of these hats whose frequency the flight was sent to and has not called in on yet, or null. */
export function sentHere(record, hats) {
  const { state, values } = record.facts.frequency;
  return state === 'SENT' && hats.includes(values.position) ? values.position : null;
}

/** The pilot has called in at one of these hats, whoever holds control: ERAM's VCI, "checked in on frequency". */
export function isOnFrequencyOf(record, hats) {
  const { state, values } = record.facts.frequency;
  return state === 'ON_FREQUENCY' && hats.includes(values.position);
}

const RUNWAY = { CLOSED: 'CLSD', SUSPENDED_WORKS: 'WORKS', SUSPENDED_INSPECTION: 'INSP' };
// The runway in use (crc-sync facts/place/runway-use.js): ▶ marks an end in use, then how, when not both ways.
const USE = { ARRIVALS: 'ARR', DEPARTURES: 'DEP', BOTH: '' };

/**
 * A runway end's chip in the strips panel's header and the airport panel's RUNWAY section.
 * @param {object} end the runway-end place  @param {object|null} runway the runway it belongs to  @param {string} name
 * @returns {{ text: string, tone: ''|'attn' }} `▶05 ARR ILS` for an end in use; amber when a departure needs a release
 *   or the runway is not open
 */
export function runwayChip(end, runway, name) {
  const use = end.facts.runwayUse;
  const inUse = !!use && Object.hasOwn(USE, use.state);
  const held = end.facts.releaseSwitch?.state === 'REQUIRED' ? 'HFR' : '';
  const status = RUNWAY[runway?.facts.runwayStatus?.state] ?? '';
  const words = [inUse ? `▶${name}` : name, inUse && USE[use.state], inUse && use.values.approach, held, status];
  return { text: words.filter(Boolean).join(' '), tone: held || status ? 'attn' : '' };
}

/** Is a release asked of one of these hats? */
export const asksRelease = (requests, hats) => requests.some(r => r.fact === 'clearance' && hats.includes(r.to));

/** The blue button of a request addressed to this hat: who asks for what, in a word. */
export function requestButton(r) {
  if (r.fact === 'control') {
    const at = triggerText(r.transition.args.trigger);
    return { label: `${r.from} ▸`, tip: `handoff from ${r.from}${at ? `, control at ${at}` : ''}` };
  }
  if (r.fact === 'clearance') return { label: 'REL', tip: 'release' };
  if (r.relation?.kind === 'pointOut') return { label: `PO ${r.from}`, tip: `point out from ${r.from}` };
  return { label: `${r.from} ?`, tip: `request from ${r.from}` };
}
