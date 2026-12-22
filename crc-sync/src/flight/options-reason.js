'use strict';

// A refusal said as the field's reason (docs/wip/DES-STATE-MODEL.md §5.7: "when not writable, shown as a tooltip";
// STATE-MODEL-PLAN-S2 Task 6): "AP holds control", "offered by CD: accept first". A NOT_WRITER names who may; what that
// Position is to the fact comes from the kind's writer rule (the first one a controller can meet, writer-rules.js), so
// "LC owns the runway" and "AP gives the release" read as the rule they come from. Words only: no rule lives here.

const { isRefusal } = require('./refusal.js');

/** What the named Position is, per writer rule (writer-rules.js EVALUATORS). */
const IS = Object.freeze({
  controlHolder: 'holds control',
  movementAreaOwner: 'owns the movement area',
  runwayOwner: 'owns the runway',
  clearanceIssuer: 'issues the clearance',
  releaseOwner: 'gives the release',
  areaAgency: 'has the airspace',
  frequencyAddressee: 'was called',
  role: 'has the role',
  fieldRole: 'works the field',
  radarFinal: 'works the radar final',
  anyPosition: 'may',
  party: 'is a party',
});

const list = (xs) => xs.join(' or ');

/** NOT_WRITER: `<who> <what it is>`, or its detail when it names nobody. */
function notWriterText(refusal, rule) {
  const what = rule && Object.hasOwn(IS, rule.by) ? IS[rule.by] : 'may';
  if (typeof refusal.by === 'string') return `${refusal.by} ${what}`;
  if (Array.isArray(refusal.candidates) && refusal.candidates.length > 0) return `${list(refusal.candidates)} ${what}`;
  return refusal.detail ? String(refusal.detail) : 'nobody may';
}

/** RECEIVER_APPROVAL_NEEDED: whose approval, and the words that state it (`CW <POS>…`, S9). */
function approvalText(refusal) {
  const who = typeof refusal.by === 'string' ? [refusal.by] : refusal.candidates ?? [];
  const owner = who.length === 1 ? `${who[0]}'s approval` : `the approval of ${who.join(', ')}`;
  return `needs ${owner}: CW ${who.join(' ')}`;
}

/**
 * @param {object} refusal a refusal from `may`
 * @param {object|undefined} rule the kind's writer rule the reason speaks for
 * @returns {string}
 */
function reasonText(refusal, rule) {
  if (!isRefusal(refusal)) throw new Error(`reasonText: not a refusal ${JSON.stringify(refusal)}`);
  switch (refusal.refusal) {
    case 'NOT_WRITER': return notWriterText(refusal, rule);
    case 'OFFERED_ACCEPT_FIRST': return `offered by ${refusal.by}: accept first`;
    case 'NOBODY_HOLDS_CONTROL': return 'nobody holds control';
    case 'RECEIVER_APPROVAL_NEEDED': return approvalText(refusal);
    case 'UNKNOWN_POSITION': return `${refusal.detail} is not a Position this session holds`;
    case 'SUBJECT_ENDED': return 'the flight has ended';
    default: return refusal.detail ? `${refusal.refusal}: ${refusal.detail}` : refusal.refusal;
  }
}

module.exports = { reasonText };
