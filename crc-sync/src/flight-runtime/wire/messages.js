'use strict';

// The flight wire's inbound shape checks (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §7). Every
// client -> server message is `{ type, version: 1, ... }`; this file checks only the shape (keys present, their kinds,
// no unknown key) and answers BAD_ARGS naming what is wrong. What the words mean, who may write and what the state
// allows is the grammar's, the writer rules' and the engine's: nothing here repeats a rule.
//   flight-entry   { clientMutationId, hat, subjectId, text, basedOn }   a typed line on a flight or a place (questions.md
//                  Q9: `subjectId` may name a place), one action or several (H290); `CW <POS>…` rides in the text (Q6).
//                  `basedOn` is `{ facts: { name: version }, relations: { id: version } }`: everything the controller
//                  read of the subject, since only the server knows what the words write
//   flight-answer  { clientMutationId, hat, requestId, answer, args? }                   a request's button (DES §5.4)
//   flight-undo    { clientMutationId, hat, subjectId }                                  DES §7, S7
//   flight-create  { clientMutationId, hat, callsign, rules, airborne, aircraft?, planRef? }   Q13: `airborne`
//                  required; a client's `planRef` is accepted and stripped (only the server's adopt sets it, ADR 0175 §3)
//   flight-end     { clientMutationId, hat, subjectId }                                  DROPPED by hand (DES §5.1)
//   flight-bind    { clientMutationId, hat, subjectId, trackId }                         S5; trackId null unbinds
//   flight-view    { clientMutationId, hat, subjectId, order?, colour?, remarks?, dismissed? }  the hat's Facility's
//                  marks (DES §5.1 View), at least one
//   flight-suggest { clientMutationId, hat, subjectId, text? }                           the words valid now for the
//                  hat on a flight or a place (flight/suggest), or behind `text`, the finished words of a line; changes
//                  nothing, answered with flight-suggestions
//   flight-resync  {}                                                                    answered with a snapshot
// There is no message that names a fact kind or a source: every input the wire makes is a controller's, from the
// session's own words (mid review: MARSA's `leave` and every world or effect-only kind never come in over the wire).

const { refuse } = require('../../flight/refusal.js');

const VERSION = 1;

const isText = (x) => typeof x === 'string' && x.length > 0;
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isVersions = (x) => isPlain(x) && Object.values(x).every(v => Number.isInteger(v) && v >= 0);
/** A typed line: the splitter (src/flight/line/split.js) tries every length, so its cost grows with the square of this. */
const LINE_MAX = 500;
const CHECKS = {
  text: [isText, 'non-empty text'],
  line: [(x) => typeof x === 'string' && x.length <= LINE_MAX, `text of at most ${LINE_MAX} characters`],
  boolean: [(x) => typeof x === 'boolean', 'true or false'],
  object: [isPlain, 'an object'],
  basedOn: [(x) => isPlain(x) && Object.keys(x).sort().join() === 'facts,relations' && Object.values(x).every(isVersions),
    '{ facts, relations }, each the versions by name'],
  trackId: [(x) => x === null || isText(x) || Number.isFinite(x), 'a track id or null'],
  any: [() => true, ''],
};

const HEAD = { clientMutationId: 'text', hat: 'text' };

/** Per type: `{ required: { key: check }, optional: { key: check }, strip: [keys dropped after the check] }`. */
const SHAPES = Object.freeze({
  'flight-entry': { required: { ...HEAD, subjectId: 'text', text: 'line', basedOn: 'basedOn' } },
  'flight-answer': { required: { ...HEAD, requestId: 'text', answer: 'text' }, optional: { args: 'object' } },
  'flight-undo': { required: { ...HEAD, subjectId: 'text' } },
  'flight-create': { required: { ...HEAD, callsign: 'text', rules: 'text', airborne: 'boolean' },
    optional: { aircraft: 'object', planRef: 'any' }, strip: ['planRef'] },
  'flight-end': { required: { ...HEAD, subjectId: 'text' } },
  'flight-bind': { required: { ...HEAD, subjectId: 'text', trackId: 'trackId' } },
  'flight-view': { required: { ...HEAD, subjectId: 'text' },
    optional: { order: 'any', colour: 'any', remarks: 'any', dismissed: 'any' }, atLeastOne: ['order', 'colour', 'remarks', 'dismissed'] },
  'flight-suggest': { required: { ...HEAD, subjectId: 'text' }, optional: { text: 'line' } },
  'flight-resync': { required: {} },
});

const MESSAGE_TYPES = Object.freeze(Object.keys(SHAPES));
const VIEW_MARKS = Object.freeze(SHAPES['flight-view'].atLeastOne);

/** @returns {boolean} the flight wire answers this message type */
const handles = (type) => typeof type === 'string' && Object.hasOwn(SHAPES, type);

/**
 * The message checked and cleaned.
 * @param {object} msg a parsed client message whose `type` the wire handles
 * @returns {{ msg: object } | { refusal: object }} the message without its stripped keys, or BAD_ARGS
 */
function checkMessage(msg) {
  const shape = SHAPES[msg.type];
  const bad = (detail) => ({ refusal: refuse('BAD_ARGS', { detail: `${msg.type}: ${detail}` }) });
  if (msg.version !== VERSION) return bad(`version is ${VERSION}`);
  const known = new Set(['type', 'version', ...Object.keys(shape.required), ...Object.keys(shape.optional ?? {})]);
  const unknown = Object.keys(msg).filter(k => !known.has(k));
  if (unknown.length) return bad(`unknown key ${unknown.sort().join(', ')}`);
  for (const [key, check] of Object.entries(shape.required)) {
    if (!Object.hasOwn(msg, key)) return bad(`${key} is required`);
    if (!CHECKS[check][0](msg[key])) return bad(`${key} is ${CHECKS[check][1]}`);
  }
  for (const [key, check] of Object.entries(shape.optional ?? {})) {
    if (Object.hasOwn(msg, key) && msg[key] !== undefined && !CHECKS[check][0](msg[key])) return bad(`${key} is ${CHECKS[check][1]}`);
  }
  if (shape.atLeastOne && !shape.atLeastOne.some(k => Object.hasOwn(msg, k))) return bad(`names one of ${shape.atLeastOne.join(', ')}`);
  const clean = { ...msg };
  for (const k of shape.strip ?? []) delete clean[k];
  return { msg: clean };
}

module.exports = { VERSION, MESSAGE_TYPES, VIEW_MARKS, handles, checkMessage };
