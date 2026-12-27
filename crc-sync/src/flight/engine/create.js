'use strict';

// Making a flight record (docs/wip/DES-STATE-MODEL.md §5.1, §5.6; STATE-MODEL-PLAN-S2 Task 2, S1, S3, S4; questions.md
// Q12, Q13). Two inputs make one:
//   controller  { source: 'controller', hat, sessionHats, create: { callsign, rules, airborne, aircraft?, beacon?,
//               planRef? } }: the hat is one the session holds (UNKNOWN_POSITION) and on its Facility's `create` list
//               (`Lookups.mayCreate`, S1: NO_CREATE_GRANT). `airborne` is required with no default (Q13: a strip for an
//               aircraft already in the air is not PARKED). `planRef` is set only by the server's adopt (Q13, H193; the
//               wire strips a client's).
//   world       { source: 'world', create: { callsign, rules, planRef, holder, plan: 'FILED', airborne?, aircraft?,
//               beacon? } }: a plan posting (ADR 0175). `airborne` absent is false: a plan posts to its departure field
//               before it departs (Ruling (lane B): a posted plan is on the ground, ADR 0175 §1; not a default field).
//   world       { source: 'world', create: { callsign, rules, holder, airborne, shipAircraft, aircraft?, beacon? } }: a ship aircraft
//               that has no flight and needs one (ship-aircraft/link-due.js; ADR 0220). It is tied to it in the same item.
// A record a Position at a ship makes for a flight in the air is a visitor's: its ship aircraft is made with it (visitor.js).
// A beacon is four octal digits, and one another ACTIVE flight binds is CODE_IN_USE (ADR 0175 §7, Q35); a controller's
// beacon the aircraft selects itself is CODE_NOT_ASSIGNED (5-2-3..5-2-6), a posted plan's never is.
// The callsign is trimmed and upper-cased; another live flight with it, case-blind, is CALLSIGN_IN_USE (local: one
// live record per callsign, DES §5.1; a JOINED formation's member counts, through its lead, 2-1-13; the refusal's
// `heldBy` names that flight, never `subjectId`, which an ack carries for its own subject: mid review R1 M7b). Control starts HELD by the making
// hat or the posting target (S3); every fact at its initial, version 0. With a planRef the plan fact files in the same
// item through its own `file` kind (H193), so the item holds one `record` change whatever it carries. The id is
// ctx.nextId('f') (S4). Cause `{ subjectId, kind: 'create' }` (Q12).

const { newFlight } = require('../record.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse, isRefusal } = require('../refusal.js');
const { hatProblem } = require('../authority.js');
const { draftOf, put, freshId } = require('./world.js');
const { stepDerived, runDerived } = require('./derive.js');
const { subjectOf } = require('./step.js');
const { arrives } = require('../ship-aircraft/visitor.js');
const { callsignOf, callsignHolder } = require('./callsigns.js');
const { codeHeldBy } = require('../world-reads.js');

const RULES = Object.freeze(['IFR', 'VFR', 'SVFR']);
const ARGS = Object.freeze({
  controller: { required: ['callsign', 'rules', 'airborne'], optional: ['aircraft', 'beacon', 'planRef'] },
  world: { required: ['callsign', 'rules', 'planRef', 'holder', 'plan'], optional: ['airborne', 'aircraft', 'beacon'] },
  ship: { required: ['callsign', 'rules', 'holder', 'airborne', 'shipAircraft'], optional: ['aircraft', 'beacon'] },
});
const AIRCRAFT_TEXT = Object.freeze(['type', 'wake', 'equipment']);
// A four-digit octal beacon code (7110.65 5-2-1; AIM 4-1-20).
const BEACON_RE = /^[0-7]{4}$/;
const FILE_ROW = 'create: the plan files (H193)';

const SHIP_ROW = 'create: its ship aircraft (ADR 0220)';

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (detail) => refuse('BAD_ARGS', { detail });
const textOrNull = (x) => x === null || (typeof x === 'string' && x.length > 0);

function aircraftProblem(a) {
  if (a === undefined) return null;
  if (!isPlain(a)) return bad('aircraft is an object');
  const keys = checkArgs(a, { optional: [...AIRCRAFT_TEXT, 'military'] });
  if (keys) return bad(`aircraft: ${keys.detail}`);
  const text = AIRCRAFT_TEXT.find(k => a[k] !== undefined && !textOrNull(a[k]));
  if (text) return bad(`aircraft ${text} is text or null`);
  return a.military === undefined || typeof a.military === 'boolean' ? null : bad('aircraft military is a boolean');
}

/** BAD_ARGS (or UNKNOWN_POSITION for a posting target) unless `spec` is a create of `source`, else null. */
function specProblem(spec, source, lookups) {
  const form = source === 'world' && spec?.shipAircraft !== undefined ? 'ship' : source;
  const keys = checkArgs(spec, ARGS[form]);
  if (keys) return keys;
  if (!callsignOf(spec.callsign)) return bad('callsign is text');
  if (!RULES.includes(spec.rules)) return bad(`rules ${spec.rules} is not one of ${RULES.join(' ')}`);
  if (spec.airborne !== undefined && typeof spec.airborne !== 'boolean') return bad('airborne is a boolean');
  if (spec.beacon !== undefined && spec.beacon !== null && !(typeof spec.beacon === 'string' && BEACON_RE.test(spec.beacon))) {
    return bad('beacon is four octal digits');
  }
  if (spec.planRef !== undefined && !(typeof spec.planRef === 'string' && spec.planRef)) return bad('planRef is text');
  if (source === 'world') {
    if (form === 'world' && spec.plan !== 'FILED') return bad('a posted plan starts FILED');
    if (!lookups.isPosition(spec.holder)) return refuse('UNKNOWN_POSITION', { detail: String(spec.holder) });
  }
  return aircraftProblem(spec.aircraft);
}

/**
 * A beacon another ACTIVE flight binds is CODE_IN_USE (ADR 0175 §7; questions.md Q35: two flights never bind one code;
 * mid review R1 M4), as `clear` refuses it (facts/clearance.js). world-reads.js `codeHeldBy` over the world the create
 * is made in answers null for a shared code.
 */
function codeProblem(beacon, world, ctx, source) {
  if (beacon === undefined || beacon === null) return null;
  const why = source === 'controller' ? ctx.lookups.neverAssignedWhy(beacon) : null;
  if (why !== null) return refuse('CODE_NOT_ASSIGNED', { detail: why });
  const holder = codeHeldBy(world, beacon, ctx.lookups);
  return holder === null ? null : refuse('CODE_IN_USE', { detail: `${beacon} is held by ${holder}` });
}

/** Why the ship aircraft it is for cannot have it, or null. */
function forShipProblem(spec, world) {
  if (spec.shipAircraft === undefined) return null;
  const aircraft = subjectOf(world, spec.shipAircraft);
  if (isRefusal(aircraft)) return aircraft;
  if (aircraft.kind !== 'shipAircraft') return refuse('UNKNOWN_SUBJECT', { detail: `${aircraft.id} is not a ship aircraft` });
  return aircraft.flightId === null ? null : bad(`${aircraft.id} has a flight`);
}

/** Who may make it: a world posting anyone; a controller a hat it holds on the `create` list. */
function grantProblem(input, ctx) {
  if (input.source === 'world') return null;
  if (input.source !== 'controller') return bad(`a ${input.source} does not make a flight`);
  const hat = hatProblem(input, ctx.lookups);
  if (hat) return hat;
  return ctx.lookups.mayCreate(input.hat) === true ? null : refuse('NO_CREATE_GRANT', { detail: input.hat });
}

/**
 * The create input's draft (see the head of this file).
 * @param {object} world
 * @param {object} input a CreateInput
 * @param {{ ctx, top, effectsOf }} env the engine's env (apply.js)
 * @returns {{ draft, subjectId, cause } | Refusal}
 */
function viaCreate(world, input, env) {
  const spec = input.create;
  const no = grantProblem(input, env.ctx) ?? specProblem(spec, input.source, env.ctx.lookups) ?? forShipProblem(spec, world);
  if (no) return no;
  const callsign = callsignOf(spec.callsign);
  const holderOfCallsign = callsignHolder(world, callsign);
  if (holderOfCallsign) return refuse('CALLSIGN_IN_USE', { heldBy: holderOfCallsign, detail: callsign });
  const code = codeProblem(spec.beacon, world, env.ctx, input.source);
  if (code) return code;
  const id = freshId(env.ctx, 'f', world.flights);
  const holder = input.source === 'world' ? spec.holder : input.hat;
  const record = newFlight({ id, callsign, aircraft: spec.aircraft ?? {}, beacon: spec.beacon ?? null, rules: spec.rules,
    planRef: spec.planRef ?? null, init: { control: { holder }, surface: { airborne: spec.airborne === true } } });
  let draft = put(draftOf(world), { type: 'record', subjectId: id }, record);
  if (spec.planRef !== undefined) {
    const file = { source: 'effect', subjectId: id, fact: 'plan', kind: 'file', args: { planRef: spec.planRef } };
    draft = stepDerived(draft, { row: FILE_ROW, input: file }, env, 1);
    if (isRefusal(draft)) return draft;
  }
  const ship = spec.shipAircraft !== undefined ? [{ link: { subjectId: spec.shipAircraft, flightId: id } }] : arrives(draft.world, id, env.ctx);
  draft = runDerived(draft, ship.map(d => ({ row: SHIP_ROW, ...d })), env, 0);
  if (isRefusal(draft)) return draft;
  return { draft, subjectId: id, cause: { subjectId: id, kind: 'create' } };
}

module.exports = { viaCreate };
