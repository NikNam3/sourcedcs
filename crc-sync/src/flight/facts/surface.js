'use strict';

// surface: where a flight is on (or over) the airfield (docs/wip/DES-STATE-MODEL.md §5.2 surface; STATE-MODEL-PLAN-S1
// Task 6). values (surface-values.js): { runwayEnd, intersection, taxiRoute, holdShort, landingType, continue,
// restrictedLowApproach, before, afterLanding, departedFrom, crossing, held, stand }.
//   runwayEnd   the runway end it holds short of, lines up on, is cleared from or to, or was told to continue to;
//               cleared when it taxis, parks or gets airborne (an airborne flight occupies no runway, so a go-around
//               ends the CLEARED_TO_LAND that would block LUAW for good: questions.md Q15)
//   before      CLEARED_FOR_TAKEOFF only: the state cancelTakeoff returns to (LUAW, else HOLDING_SHORT, 3-9-11); the taxi route
//               and hold-short list are not kept through the takeoff clearance, so a HOLDING_SHORT restored by
//               cancelTakeoff has none (nothing reads them there; mid review finding 3)
//   departedFrom the field of the end `airborne` left (a takeoff, a touch-and-go, the world's departure off an end; off
//               no end, the field the flight was at, surface-field.js groundField: R1 M7c),
//               kept through a go-around (it never touched down), `land` and `continue`, cleared by `landed`
//               (STATE-MODEL-PLAN-S2 Task 5, questions.md Q26: the departure field after takeoff)
// The from-states are the controller's (the brief's table, plus Q15's airborne from CLEARED_TO_LAND and taxi from
// LUAW). A world event follows the world (Q14): `airborne`, `holdShort` and `park` from any ground state and `landed`
// from AIRBORNE too; the "departed without clearance" alert is stage 4's. Only the world's `landed` names `runwayEnd`
// and `landingType` (the track stopped there, Q36); a controller's LND takes them from the landing clearance. `field` is the Position-resolving argument
// the grammar adds to a kind without a runway token (Q13); the transition only checks it is a name.
// At a field without an operating tower (or none known, Q13) a controller's `airborne` comes from any ground state too:
// the pilot's "airborne" call, entered by the clearance issuer (ADR 0191 §6; JO 7110.65 2-3 strip fields 14, 18: the
// actual departure time; 4-3-10).
// A flight on the ground at a known field takes no entry naming another field (surface-field.js; STATE-MODEL-PLAN-S2
// S11, questions.md Q4 rule 2): BAD_ARGS, from any source but the world (the world follows the world, Q14). land and
// continue may name another field's runway (a divert, S11).

const { defineFact, checkArgs, knownEnd } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { LANDING_TYPES, GROUND, base, check } = require('./surface-values.js');
const { groundField, otherFieldProblem, filedDeparture } = require('./surface-field.js');
const { forItsField, onGround } = require('../pilot-word.js');
const mao = { by: 'movementAreaOwner' };
const ro = { by: 'runwayOwner' };
const world = { by: 'world' };
const untowered = { by: 'clearanceIssuer', untowered: true };
// The final controller of a radar approach records the tower's clearance it obtained by landline (5-10-13 a, ADR 0190).
const radar = { by: 'radarFinal' };

const bad = (detail) => refuse('BAD_ARGS', { detail });

/**
 * One kind: its args, the from-states for a controller and for the world, and what it makes.
 * @param {{ required?: string[], optional?: string[] }} spec the args; `runwayEnd` and `field` are checked here
 * @param {string[]} from a controller's from-states
 * @param {string[]|null} worldFrom the world's from-states (Q14), null: the same as a controller's
 * @param {(fact, args, ctx) => object} make the next `{ state, values }` or a refusal
 */
function kind(spec, from, worldFrom, make) {
  return (fact, args, ctx) => {
    const refusal = checkArgs(args, spec);
    if (refusal) return refusal;
    if (args.runwayEnd !== undefined && !knownEnd(ctx.lookups, args.runwayEnd)) {
      return bad(`unknown runway end ${args.runwayEnd}`);
    }
    if (args.field !== undefined && (typeof args.field !== 'string' || !args.field)) return bad('field is a field id');
    const other = ctx.source === 'world' ? null : otherFieldProblem(fact, ctx.subjectId, args, ctx.lookups);
    if (other) return bad(other);
    const allowed = ctx.source === 'world' && worldFrom ? worldFrom : from;
    if (!allowed.includes(fact.state)) return refuse('BAD_TRANSITION', { detail: `from ${fact.state}` });
    return make(fact, args, ctx);
  };
}

const FIELD_ONLY = { optional: ['field'] };

/** On the way in from a landing (surface-values.js afterLanding): from LANDED, or still on the way in. */
const inFromLanding = (fact) => fact.state === 'LANDED' || fact.values.afterLanding === true;

function taxi(fact, { route, holdShort, stand = null }) {
  if (!Array.isArray(route) || route.length === 0 || !route.every(w => typeof w === 'string' && w)) return bad('route is a list of taxiways');
  if (!Array.isArray(holdShort) || !holdShort.every(e => typeof e === 'string' && e)) return bad('holdShort is a list of runway ends');
  if (stand !== null && (typeof stand !== 'string' || !stand)) return bad('stand is a name');
  return { state: 'TAXIING', values: base({ taxiRoute: [...route], holdShort: [...holdShort], afterLanding: inFromLanding(fact), stand: stand ?? (inFromLanding(fact) ? fact.values.stand : null) }) };
}

/** The runway ends of `taxi`'s hold-short list must be known; the generic check covers only `runwayEnd`. */
function taxiKind() {
  const inner = kind({ required: ['route', 'holdShort'], optional: ['field', 'stand'] }, ['PARKED', 'LANDED', 'TAXIING', 'HOLDING_SHORT', 'LUAW'], null, taxi);
  return (fact, args, ctx) => {
    if (args && Array.isArray(args.holdShort)) {
      const unknown = args.holdShort.find(e => !knownEnd(ctx.lookups, e));
      if (unknown !== undefined) return bad(`unknown runway end ${unknown}`);
    }
    return inner(fact, args, ctx);
  };
}

/** Cleared across the runway (3-7-2 c): that one is no longer to hold short of, and stays among those it may cross on this route. */
function cross(fact, { runwayEnd }, ctx) {
  const both = ctx.lookups.runwayEnds(runwayEnd);
  const { taxiRoute, holdShort, crossing, stand } = fact.values;
  return { state: 'TAXIING', values: base({ taxiRoute, holdShort: holdShort.filter(e => !both.includes(e)), afterLanding: inFromLanding(fact),
    crossing: [...crossing.filter(e => !both.includes(e)), runwayEnd], stand }) };
}

/** "Hold position" and "continue taxiing" (3-7-2): where it is on its route is the same. */
const holding = (held) => (fact) => (fact.values.held === held ? refuse('BAD_TRANSITION', { detail: held ? 'it holds position' : 'it does not hold position' })
  : { state: fact.state, values: { ...fact.values, held } });

function luaw(fact, { runwayEnd, intersection = null }) {
  if (intersection !== null && (typeof intersection !== 'string' || !intersection)) return bad('intersection is a name');
  return { state: 'LUAW', values: base({ runwayEnd, intersection }) };
}

function takeoff(fact, { runwayEnd }, ctx) {
  // Still taxiing to the runway: every other runway along the route is crossed before the clearance (3-9-10 d).
  const toCross = fact.state === 'TAXIING' ? fact.values.holdShort.filter(e => !ctx.lookups.runwayEnds(runwayEnd).includes(e)) : [];
  if (toCross.length > 0) return refuse('BAD_TRANSITION', { detail: `to cross first: ${toCross.join(', ')} (3-9-10 d)` });
  // From LUAW the aircraft is on one runway end: a takeoff clearance names that one (3-9-4, 3-9-10; mid review 2).
  // From HOLDING_SHORT another end of the field can be right; another field is refused by kind() (S11).
  if (fact.state === 'LUAW' && runwayEnd !== fact.values.runwayEnd) return bad(`lined up on ${fact.values.runwayEnd}`);
  const keep = fact.state === 'LUAW' && fact.values.runwayEnd === runwayEnd ? fact.values.intersection : null;
  return { state: 'CLEARED_FOR_TAKEOFF', values: base({ runwayEnd, intersection: keep, before: fact.state === 'LUAW' ? 'LUAW' : 'HOLDING_SHORT' }) };
}

/** A controller's from-states for `airborne` at a towered field; at one without (or unknown, Q13) any ground state. */
const AIRBORNE_FROM = ['CLEARED_FOR_TAKEOFF', 'LANDED', 'CLEARED_TO_LAND'];

function airborne(fact, args, ctx) {
  const v = fact.values;
  if (ctx.source !== 'world' && !AIRBORNE_FROM.includes(fact.state)) {
    const field = groundField(fact, ctx.subjectId, ctx.lookups) ?? filedDeparture(ctx.subjectId, ctx.lookups) ?? args.field;
    if (typeof field === 'string' && ctx.lookups.towered(field) === true) return refuse('BAD_TRANSITION', { detail: `from ${fact.state}` });
  }
  if (ctx.source !== 'world' && fact.state === 'LANDED' && v.landingType === 'FULL_STOP') {
    return refuse('BAD_TRANSITION', { detail: 'landed for a full stop' });
  }
  // off the ground: the field it was at (its end's, else surface-field.js groundField; the world's departure from a
  // taxiway or the ramp, mid review R1 M7c); a go-around keeps the one it had
  const departedFrom = fact.state === 'CLEARED_TO_LAND' ? v.departedFrom
    : (typeof v.runwayEnd === 'string' ? ctx.lookups.fieldOf(v.runwayEnd) ?? null : groundField(fact, ctx.subjectId, ctx.lookups));
  return { state: 'AIRBORNE', values: base({ departedFrom }) };
}

function land(fact, { runwayEnd, landingType, restrictedLowApproach = false }) {
  if (!LANDING_TYPES.includes(landingType)) return bad(`landing type ${landingType}`);
  if (typeof restrictedLowApproach !== 'boolean') return bad('restrictedLowApproach is a boolean');
  if (restrictedLowApproach && landingType !== 'LOW_APPROACH') return bad('an altitude restriction only on a low approach (3-10-10)');
  return { state: 'CLEARED_TO_LAND', values: base({ runwayEnd, landingType, restrictedLowApproach, departedFrom: fact.values.departedFrom }) };
}

/**
 * Down on the runway. A controller's LND keeps what the landing clearance named; the world's event names the end the
 * track stopped on and the landing type it saw (questions.md Q36: an arrival with no landing clearance, or one that
 * stopped on another end than cleared, still lands, so 5-1-9 b's rows fire), and they replace the fact's.
 */
function landed(fact, { runwayEnd, landingType }, ctx) {
  const v = fact.values;
  const named = runwayEnd !== undefined || landingType !== undefined;
  if (named && ctx.source !== 'world') return bad('the landing clearance names the runway and the landing type (3-10-5)');
  if (landingType !== undefined && !LANDING_TYPES.includes(landingType)) return bad(`landing type ${landingType}`);
  if (!named) return { state: 'LANDED', values: base({ runwayEnd: v.runwayEnd, landingType: v.landingType, restrictedLowApproach: v.restrictedLowApproach }) };
  const type = landingType ?? v.landingType;
  return { state: 'LANDED', values: base({ runwayEnd: runwayEnd ?? v.runwayEnd, landingType: type,
    restrictedLowApproach: type === v.landingType && v.restrictedLowApproach }) };
}

/** The runway end DCS does not take off from, a parking place it cannot have (only one that has landed goes to one), or a taxi route no line of the field leads over, for an aircraft moved on our word (ground/, docs/adr/0221). */
function pilotRefusal(kindName, args, flight, lookups) {
  if (!['taxi', 'holdShort', 'luaw', 'takeoff'].includes(kindName)) return null;
  const isOut = flight.facts.surface.state !== 'LANDED' && !inFromLanding(flight.facts.surface);
  const end = args.runwayEnd ?? args.holdShort?.at(-1);
  if (isOut && lookups.aircraft(flight.id)?.refusedEnds?.includes(end)) return refuse('UNABLE_RUNWAY', { detail: end.split('/')[1], runwayEnd: end });
  if (kindName === 'taxi' && args.stand && !lookups.aircraft(flight.id)?.openStands.includes(args.stand)) return refuse('UNABLE_STAND', { detail: args.stand });
  if (kindName !== 'taxi' || lookups.canTaxi(flight.id, args)) return null;
  return refuse('UNABLE_TAXI', { detail: args.route.join(' ') });
}

const transitions = {
  taxi: taxiKind(),
  holdShort: kind({ required: ['runwayEnd'] }, ['TAXIING'], GROUND,
    (fact, { runwayEnd }, ctx) => ({ state: 'HOLDING_SHORT', values: base({ runwayEnd, taxiRoute: fact.values.taxiRoute, holdShort: fact.values.holdShort,
      afterLanding: inFromLanding(fact), crossing: fact.values.crossing.filter(e => e !== runwayEnd && !ctx.lookups.runwayEnds(runwayEnd).includes(e)), held: fact.values.held, stand: fact.values.stand }) })),
  cross: kind({ required: ['runwayEnd'] }, ['TAXIING', 'HOLDING_SHORT'], null, cross),
  holdPosition: kind(FIELD_ONLY, ['TAXIING', 'HOLDING_SHORT'], null, holding(true)),
  continueTaxi: kind(FIELD_ONLY, ['TAXIING', 'HOLDING_SHORT'], null, holding(false)),
  luaw: kind({ required: ['runwayEnd'], optional: ['intersection'] }, ['HOLDING_SHORT', 'TAXIING'], null, luaw),
  takeoff: kind({ required: ['runwayEnd'] }, ['TAXIING', 'HOLDING_SHORT', 'LUAW'], null, takeoff),
  cancelTakeoff: kind(FIELD_ONLY, ['CLEARED_FOR_TAKEOFF'], null,
    (fact) => ({ state: fact.values.before, values: base({ runwayEnd: fact.values.runwayEnd, intersection: fact.values.intersection }) })),
  airborne: kind(FIELD_ONLY, [...GROUND, 'CLEARED_TO_LAND'], null, airborne),
  land: kind({ required: ['runwayEnd', 'landingType'], optional: ['restrictedLowApproach'] }, ['AIRBORNE', 'CLEARED_TO_LAND'], null, land),
  continue: kind({ required: ['runwayEnd'] }, ['AIRBORNE'], null,
    (fact, { runwayEnd }) => ({ state: 'AIRBORNE', values: base({ runwayEnd, continue: true, departedFrom: fact.values.departedFrom }) })),
  landed: kind({ optional: ['field', 'runwayEnd', 'landingType'] }, ['CLEARED_TO_LAND'], ['CLEARED_TO_LAND', 'AIRBORNE'], landed),
  park: kind(FIELD_ONLY, ['LANDED', 'TAXIING'], GROUND.filter(s => s !== 'PARKED'), () => ({ state: 'PARKED', values: base() })),
};

module.exports = defineFact({
  name: 'surface',
  states: ['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'AIRBORNE', 'CLEARED_TO_LAND', 'LANDED'],
  initialNeeds: ['airborne'],
  initial: ({ airborne: isAirborne }) => {
    if (typeof isAirborne !== 'boolean') throw new Error(`surface: initial airborne must be a boolean, got ${JSON.stringify(isAirborne)}`);
    return { state: isAirborne ? 'AIRBORNE' : 'PARKED', values: base() };
  },
  transitions,
  writers: {
    taxi: mao, holdShort: [mao, ro, world], cross: [mao, ro], holdPosition: [mao, ro], continueTaxi: [mao, ro], luaw: ro, takeoff: ro, cancelTakeoff: ro, airborne: [ro, world, untowered], land: [ro, radar],
    continue: ro, landed: [ro, world], park: [mao, world],
  },
  cites: {
    taxi: 'AIM 4-3-18, 3-7-2; 3-9-4 (taxi off the runway from LUAW)',
    holdShort: '3-7-2; DES §5.2 surface (the world, from any ground state)',
    cross: '3-7-2 c; 3-1-3 (the runway is the local controller\'s, who gives it or lets ground control give it)',
    holdPosition: '3-7-2',
    continueTaxi: '3-7-2',
    luaw: '3-9-4',
    takeoff: '3-9-10, 3-9-11',
    cancelTakeoff: '3-9-11',
    airborne: 'DES §5.2 surface; 3-8-2 (touch-and-go); P/CG GO AROUND, 3-8-1 (go-around); untowered: 2-3 fields 14, 18, 4-3-10 (ADR 0191)',
    land: '3-10-5, 3-8-1, TBL 2-3-11 L; 3-10-10 (altitude-restricted low approach); 5-10-13 a (a radar final controller issues the tower\'s clearance)',
    continue: '3-10-5, 3-9-4 (no safety logic)',
    landed: '3-10-5, 3-8-2; the world names the end and the type: 3-10-5, 5-1-9 b (questions.md Q36)',
    park: 'DES §5.1 life',
  },
  pilot: {
    airborne: 'NOTHING', landed: 'NOTHING', park: 'NOTHING',
    taxi: onGround('FLIES'), holdShort: onGround('FLIES'), cross: onGround('FLIES'), holdPosition: onGround('FLIES'), continueTaxi: onGround('FLIES'),
    luaw: onGround('FLIES'), takeoff: onGround('FLIES'), cancelTakeoff: onGround('FLIES'),
    land: forItsField('SAYS', ({ landingType }) => landingType === 'FULL_STOP'), continue: forItsField('SAYS'),
  },
  pilotRefusal,
  persist: { version: 3, check, migrate: { 1: (s) => ({ ...s, values: { ...s.values, crossing: [], held: false } }), 2: (s) => ({ ...s, values: { ...s.values, stand: null } }) } },
});
