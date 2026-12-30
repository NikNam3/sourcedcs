'use strict';

// One evaluator per WriterRule.by (docs/wip/DES-STATE-MODEL.md §5.6; H202, H205, H212, H213; STATE-MODEL-PLAN-S1
// Task 12; questions.md Q13, Q19, Q22, Q25; rulings R5, M4, M6). authority.js asks the rules a fact or relation
// declares for the kind; each evaluator answers null (the hat may) or a refusal naming who may. A list of rules is
// any of (oneOf). Nothing here guesses: a lookup that answers null names nobody (ADR 0172 §6).
//
// The question `q` = { hat, input, args, subject, relation, creating, world, lookups }:
//   subject    the record the input names (a flight, or a place for a place fact; a relation input's strip flight)
//   relation   a relation input's relation, existing or as its creating kind makes it (M4), else null
//   creating   true when `relation` is made by this very entry
//
//   controlHolder       the control of the subject flight, or of a relation's first flight party (writer-control.js)
//   movementAreaOwner,  the owner of the writer field (Q13; STATE-MODEL-PLAN-S2 S11, questions.md Q4): the field of the
//   runwayOwner         runway end the entry names (args.runwayEnd: the runway named decides, for every runway kind);
//                       else the field of the flight's own surface.runwayEnd (the runway it is on belongs to its owner,
//                       H212); else args.field. A surface entry on a flight on the ground at a known field that names
//                       another field is BAD_ARGS (facts/surface-field.js, Q4 rule 2), before anyone's authority. This
//                       supersedes final review 2 #6 ("a typed end of another field does not move it"): an arrival may
//                       be cleared to another field's runway by that field's tower (S11). For a place its own field (a
//                       runway: its first end's, Q22). The pattern of a flight at a ship, with no field named, is her Air Boss's
//                       (CV NATOPS 4.1.3; ADR 0220)
//   clearanceIssuer     the plan's posting target or the control holder (DES §5.6: either). The approval of 5-4-5 b binds
//                       the transferring controller, the holder (Q19 "by the holder"): the posting target, transferring
//                       nothing, needs none (final review 2 #8)
//   releaseOwner        a place: releaseOwner(place.id) (Q22). A flight from a towered departure field: the release owner
//                       of args.runwayEnd, else of the end its clearance awaits, else of the end it holds short of
//                       (H202); from a field without an operating tower, or none known, the clearance issuer (M6,
//                       4-3-4 a, b: the IFR controller who issued the hold gives the release)
//                       `untowered: true` narrows it to a departure field without an operating tower, or none known
//                       (Q13): at a towered one nobody by this rule (ADR 0191 §6: the pilot's "airborne" off an
//                       uncontrolled field, JO 7110.65 2-3 strip fields 14, 18, 4-3-10; so AP never writes it at LTAG)
//   areaAgency          who may let a flight into a relation's airspace (H302, H306; airspace-reads.js agenciesOf): for a block its using and its controlling Position (14
//                       CFR 73.13, 73.15 (c), 73.17), for a prohibited area the using one alone (73.83); Class B and an IR route
//                       are the flight's controller's clearance (7-9-2, 9-2-6): controlRule. An altitude said with it is that
//                       controller's to give; from an agency that is not, an exact block only names the block
//   frequencyAddressee  the Position the flight was sent to (frequency.values.position)
//   role                roleOf(hat) === rule.role
//   radarFinal          the control holder of a flight on a radar approach (PA, SA, lateral APPROACH_CLEARED) to a towered
//                       field, for a clearance 5-10-13 a names (land, touch-and-go, low approach) to the approach's own
//                       end. The final controller obtains it from the tower by landline (the LOA's; no flow in the
//                       system, V26-PLAN-PAR Q1) and records the result; the runway checks run as for the tower's own
//                       entry (runway-checks.js, ADR 0190)
//   fieldRole           a place: the hat has rule.role and works the place's field (fieldsOf, Q16): a PAR sets its own
//                       field's PAR values, not another field's (ADR 0190)
//   shipRole            a ship, one of her catapults or an aircraft at her: the hat has rule.role and works that ship (shipsOf). On a relation
//                       `partyRole` names the flight party whose ship it is: a tanker's (relations/tanking.js).
//                       `caseOne` lets the rule hold only while the ship recovers in Case I (facts/place/delta.js)
//   anyPosition         every Position
//   world               never a controller
//   party (R5, M4)      a Position party is the hat, or the hat may instruct an ACTIVE flight party (controlRule). The
//                       Position parties of a relation this entry creates do not count: they are the hat itself or a
//                       Position the entry names (visualSep's applier, M13), and an entry is not its own authority.
//                       `partyRole` narrows it to the Position parties of that role (a point-out's receiver approves,
//                       5-4-7 b); `every` asks the hat to instruct every ACTIVE flight party (a join ends the members'
//                       records: H205, ownership never moves as a side effect; final review 2 #2, #9).

const { APPROVAL_FACTS, notWriter, controlRule, instructs } = require('./writer-control.js');
const { otherFieldProblem, filedDeparture } = require('./facts/surface-field.js');
const { airspaceOf, isBlock, agenciesOf } = require('./airspace-reads.js');
const { departureFieldOf } = require('./world-reads.js');
const { shipAircraftOfFlight } = require('./ship-aircraft/reads.js');
const { RADAR_APPROACHES } = require('./facts/lateral-args.js');
const { ROLES } = require('../facility/roles.js');
const { refuse } = require('./refusal.js');

const isFlight = (x) => Boolean(x) && x.kind === 'flight';
const isPlace = (x) => Boolean(x) && x.kind === 'place';
const known = (x) => x !== null && x !== undefined;

/** null when `owner` is the hat, else NOT_WRITER naming the owner (or nobody, with `detail`). */
const ownerIs = (owner, q, detail) => (known(owner) && owner === q.hat ? null : notWriter([owner], detail));

/** The flight whose control decides: a relation's first flight party (relation-kit.js), else the subject flight. */
function controlFlight(q) {
  if (q.relation) {
    const p = q.relation.parties.find(x => x.flightId !== undefined);
    return p && Object.hasOwn(q.world.flights, p.flightId) ? q.world.flights[p.flightId] : null;
  }
  return isFlight(q.subject) ? q.subject : null;
}

/** A change of path, altitude, speed or clearance on the subject flight (Q19); an altitude said with a relation is one. */
const needsApproval = (q) => (q.relation ? q.args.level !== undefined : isFlight(q.subject) && APPROVAL_FACTS.includes(q.input.fact));

/** The field of a place (Q22), or null. */
function placeField(place, lookups) {
  if (place.placeKind === 'field') return place.id;
  if (place.placeKind === 'runwayEnd') return lookups.fieldOf(place.id);
  const ends = place.values && place.values.ends;
  if (place.placeKind === 'runway' && Array.isArray(ends) && ends.length > 0) return lookups.fieldOf(ends[0]);
  return null;
}

/** The field whose owner writes (Q13, S11), null, or BAD_ARGS for a ground entry naming another field (Q4 rule 2). */
function writerField(q) {
  if (isPlace(q.subject)) return placeField(q.subject, q.lookups);
  const flight = isFlight(q.subject) ? q.subject : null;
  const surface = flight ? flight.facts.surface : undefined;
  const other = q.input.fact === 'surface' && !q.relation && flight ? otherFieldProblem(surface, flight.id, q.args, q.lookups) : null;
  if (other) return refuse('BAD_ARGS', { detail: other });
  if (q.args.runwayEnd !== undefined) return q.lookups.fieldOf(q.args.runwayEnd);
  const end = surface ? surface.values.runwayEnd : null;
  if (known(end)) return q.lookups.fieldOf(end);
  return q.args.field !== undefined ? q.args.field : null;
}

/** Whether the hat is the Air Boss of the ship the flight flies at (null, a refusal), or undefined when it is at none. */
function airBoss(q) {
  const [aircraft] = isFlight(q.subject) ? shipAircraftOfFlight(q.world, q.subject.id) : [];
  return aircraft && roleAt(aircraft.ship, q.lookups.shipsOf, 'ship', { role: ROLES.CV_PRIFLY }, q);
}

/** A refusal over the field's owner, answered by `lookup` (movementAreaOwner or runwayOwner). */
const fieldOwner = (lookup) => (rule, q) => {
  const field = writerField(q);
  if (field !== null && typeof field === 'object') return field;
  if (!known(field) && q.input.fact === 'pattern') { const boss = airBoss(q); if (boss !== undefined) return boss; }
  if (!known(field)) return notWriter([], 'no field: the runway end or the field typed decides who may');
  return ownerIs(q.lookups[lookup](field), q, `${field}: no ${lookup}`);
};

/** Refusals the hat lifts itself (an attestation), so they say more than "somebody else may". */
const SELF_FIXABLE = Object.freeze(['RECEIVER_APPROVAL_NEEDED']);
/**
 * One refusal for the refusals of several rules, none of which let the hat write: one the hat can lift itself first;
 * else NOT_WRITER naming every Position the refusals name; else the first that is not a bare NOT_WRITER
 * (NOBODY_HOLDS_CONTROL); else the first.
 */
function oneOf(refusals) {
  const own = refusals.find(r => SELF_FIXABLE.includes(r.refusal));
  if (own) return own;
  const named = refusals.flatMap(r => (r.refusal === 'NOT_WRITER' ? (r.by !== undefined ? [r.by] : r.candidates ?? []) : []));
  if (named.length > 0) return notWriter(named);
  return refusals.find(r => r.refusal !== 'NOT_WRITER') ?? refusals[0];
}

/** The departure field has an operating tower (`untowered: true` rules it out, ADR 0191 §6). */
function toweredField(flight, q) {
  const field = (flight ? departureFieldOf(q.world, flight.id, q.lookups) ?? filedDeparture(flight.id, q.lookups) : null) ?? q.args.field;
  return known(field) && q.lookups.towered(field) === true ? field : null;
}

function clearanceIssuer(rule, q) {
  const flight = controlFlight(q);
  const towered = rule.untowered === true ? toweredField(flight, q) : null;
  if (towered !== null) return notWriter([], `${towered} has a tower`);
  const target = flight ? q.lookups.planTarget(flight.id) : null;
  if (known(target) && target === q.hat) return null;
  const ctl = controlRule(flight, q, needsApproval(q));
  if (ctl === null) return null;
  return oneOf([notWriter([target], 'no posting target'), ctl]);
}

function releaseOwner(rule, q) {
  if (isPlace(q.subject)) return ownerIs(q.lookups.releaseOwner(q.subject.id), q, `${q.subject.id}: no release owner`);
  const flight = controlFlight(q);
  if (!flight) return notWriter([], 'no flight');
  const field = departureFieldOf(q.world, flight.id, q.lookups);
  if (!known(field) || q.lookups.towered(field) !== true) return clearanceIssuer(rule, q);
  const { clearance, surface } = flight.facts;
  const end = [q.args.runwayEnd, clearance && clearance.values.runwayEnd, surface && surface.values.runwayEnd].find(known);
  if (!known(end)) return notWriter([], 'no runway end: its release owner decides');
  return ownerIs(q.lookups.releaseOwner(end), q, `${end}: no release owner`);
}

function areaAgency(rule, q) {
  const area = q.relation ? q.lookups.airspace(airspaceOf(q.relation)) : null;
  const flight = controlFlight(q);
  const who = area ? agenciesOf(area.rule, area) : null;
  if (!who) return controlRule(flight, q, needsApproval(q));
  if (!who.includes(q.hat)) return notWriter(who, `${area.id} has no agency`);
  const { level, bookingId } = q.args;
  if (level === undefined) return null;
  if (instructs(flight, q.hat)) return controlRule(flight, q, needsApproval(q));
  return area.hot.some(h => h.bookingId === bookingId && isBlock(level, h)) ? null : notWriter([], 'the altitude is the controller\'s to assign');
}

function frequencyAddressee(rule, q) {
  const flight = controlFlight(q);
  const frequency = flight ? flight.facts.frequency : undefined;
  return ownerIs(frequency ? frequency.values.position : null, q, 'the flight was sent to no Position');
}

/** The relation's ACTIVE flight parties' records. */
function activeFlights(q) {
  return q.relation.parties
    .map(p => (p.flightId !== undefined && Object.hasOwn(q.world.flights, p.flightId) ? q.world.flights[p.flightId] : null))
    .filter(fl => fl && fl.life.state === 'ACTIVE');
}

function party(rule, q) {
  if (!q.relation) return notWriter([], 'not a relation');
  const own = q.creating ? [] : q.relation.parties.filter(p => p.positionId !== undefined);
  const positions = own.filter(p => rule.partyRole === undefined || p.role === rule.partyRole).map(p => p.positionId);
  if (positions.includes(q.hat)) return null;
  if (rule.partyRole !== undefined) return notWriter(positions, `no ${rule.partyRole} party`);
  const flights = activeFlights(q);
  const answers = flights.map(fl => controlRule(fl, q, false));
  if (rule.every) {
    const others = answers.filter(r => r !== null);
    return others.length === 0 && flights.length > 0 ? null : oneOf(others.length ? others : [notWriter([], 'no ACTIVE flight')]);
  }
  if (answers.includes(null)) return null;
  return oneOf([notWriter(positions), ...answers]);
}

/** The clearances a final controller obtains from the tower and issues (5-10-13 a). */
const TOWER_CLEARANCES = Object.freeze(['FULL_STOP', 'TOUCH_AND_GO', 'LOW_APPROACH']);

function radarFinal(rule, q) {
  const flight = isFlight(q.subject) ? q.subject : null;
  const lateral = flight ? flight.facts.lateral : undefined;
  const approach = lateral && lateral.state === 'APPROACH_CLEARED' ? lateral.values.approach : null;
  if (!approach || !RADAR_APPROACHES.includes(approach.type)) return notWriter([], 'not on a radar approach (PA, SA)');
  if (!TOWER_CLEARANCES.includes(q.args.landingType)) return notWriter([], 'a final controller issues a landing, touch-and-go or low approach clearance (5-10-13 a)');
  if (q.args.runwayEnd !== approach.runwayEnd) return notWriter([], `the radar approach is to ${approach.runwayEnd}`);
  if (q.lookups.towered(q.lookups.fieldOf(approach.runwayEnd)) !== true) return notWriter([], 'no tower: no landing clearance to obtain (5-10-13)');
  return controlRule(flight, q, needsApproval(q));
}

/** The Positions with the rule's role that work `home`, a field or a ship, by `homesOf`; the hat must be one. */
function roleAt(home, homesOf, what, rule, q) {
  if (!known(home)) return notWriter([], `not a place of a ${what}`);
  const who = q.lookups.positionsWithRole(rule.role).filter(p => homesOf(p).includes(home));
  return who.includes(q.hat) ? null : notWriter(who, `${home}: no ${rule.role} works the ${what}`);
}

/** Q16: a field's `positions`. */
const fieldRole = (rule, q) => roleAt(isPlace(q.subject) ? placeField(q.subject, q.lookups) : null, q.lookups.fieldsOf, 'field', rule, q);
/** The ship the subject belongs to, or null. */
const shipOfSubject = (subject, lookups) => (isPlace(subject) ? lookups.shipOf(subject.id) : subject?.kind === 'shipAircraft' ? subject.ship : null);
/** The ship whose aircraft flies as the relation's party `role`, or null. */
function shipOfParty(role, { relation, world }) {
  const flightId = relation?.parties.find(p => p.role === role)?.flightId;
  return flightId === undefined ? null : shipAircraftOfFlight(world, flightId)[0]?.ship ?? null;
}
function shipRole(rule, q) {
  const ship = rule.partyRole === undefined ? shipOfSubject(q.subject, q.lookups) : shipOfParty(rule.partyRole, q);
  const refusal = roleAt(ship, q.lookups.shipsOf, 'ship', rule, q);
  if (refusal !== null || !rule.caseOne || q.world.places[ship]?.facts.flyingCase?.state === 'CASE_1') return refusal;
  return notWriter([], 'only in Case I');
}

const EVALUATORS = Object.freeze({
  controlHolder: (rule, q) => controlRule(controlFlight(q), q, needsApproval(q)),
  movementAreaOwner: fieldOwner('movementAreaOwner'),
  runwayOwner: fieldOwner('runwayOwner'),
  clearanceIssuer,
  releaseOwner,
  areaAgency,
  frequencyAddressee,
  role: (rule, q) => (q.lookups.roleOf(q.hat) === rule.role ? null : notWriter(q.lookups.positionsWithRole(rule.role), 'nobody has the role')),
  fieldRole,
  shipRole,
  radarFinal,
  anyPosition: () => null,
  world: () => notWriter([], 'the world writes this, not a controller'),
  party,
});

/**
 * One rule.
 * @returns {null|object} null (may) or a refusal
 * @throws on a rule this file has no evaluator for (defineFact/defineRelation refuse those at load: a programming error)
 */
function evaluateRule(rule, q) {
  if (!rule || !Object.hasOwn(EVALUATORS, rule.by)) throw new Error(`writer-rules: unknown writer rule ${JSON.stringify(rule)}`);
  return EVALUATORS[rule.by](rule, q);
}

/** A rule or a list of rules (any of): null when one lets the hat write, else one refusal (oneOf). */
function evaluateAll(rules, q) {
  const list = Array.isArray(rules) ? rules : [rules];
  const refusals = [];
  for (const rule of list) {
    const r = evaluateRule(rule, q);
    if (r === null) return null;
    refusals.push(r);
  }
  return oneOf(refusals);
}

module.exports = { evaluateRule, evaluateAll };
