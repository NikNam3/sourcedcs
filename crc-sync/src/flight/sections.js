'use strict';

// The section of a flight at a Position (docs/wip/DES-STATE-MODEL.md §6.1, H198; STATE-MODEL-PLAN-S2 Task 5;
// questions.md Q25, Q26, Q28). Pure. sectionOf answers where the flight goes in the Position's list; the caller lists
// the flights the Position sees first (visibility.js visibleTo): this file places a flight, it does not decide who
// sees it.
//   Section = { section: 'outbound'|'inbound'|'transit', group: string|null, sortKey: string, dimmed: boolean }
//
// The fields are the Position's own (`lookups.fieldsOf(pos)`, questions.md Q16): a section is per Position, and at a
// one-field Facility they are the Facility's. Ruling (lane B): the Lookups carry no Facility field list, and at a
// two-field Facility a Position that works one field places the other field's traffic as transit.
// In this order (the first that answers):
//   1. arriving and its arrival field is the Position's: inbound. Arriving: cleared to land, landed, told to continue,
//      on the way in from a landing (surface `afterLanding`), on an approach (lateral `approach`, 4-8-1), or airborne in a
//      traffic pattern (any pattern state but NONE and DEPARTING; AIM 4-3-3). Checked
//      before 2 because a landed flight's on-ground end names the field it landed at, which `departureFieldOf` reads.
//   2. not arriving, world-reads.js `departureFieldOf` is the Position's and the flight is not airborne-and-handed-off from
//      the Facility (on the ground, or control is held by a Position of the Position's Facility): outbound (the brief).
//      A sortie back to the field it left (airborne, its arrival field its departure field: out-and-back, a return, a
//      VFR pattern) is placed by the route flow of 4 first; with no flow, by this step as before (mid review R1 I3; DES
//      §6.1 "computed from its facts and the transfer routes (flow)").
//   2b. not arriving, on the ground, and the Position works it (holds its control, or is its plan target while control
//      is NONE): outbound (ADR 0191 §3, a pickup: a flight on the ground a Position works that is not coming in is
//      leaving from it; DES §6.1 "computed from its facts"). A Center works no field, and AP's pickup leaves another field
//   3. the arrival field is the Position's: inbound (the brief: "the clearance limit or plan destination").
//   4. the flow of the transfer route that brings control to this Position (`receiving` while TRANSFER_AGREED, an
//      open `control agree` request to it), else of the route it hands the flight on as the holder (TRANSFER_AGREED's
//      route, its own open `control agree` request), else `movedVia` when it holds control: that flow (DES §6.1
//      "computed from its facts and the transfer routes (flow)"; the file's `flow` is "the section the route serves",
//      schema-transfers.js). Ruling (lane B): a route serves one section at both of its ends, so the holder that offers
//      a sortie on the inbound route shows it inbound too (R1 I3: the holder's view followed `departedFrom` before).
//   5. on the ground at a field no reading names, at a Position that works a field: inbound when arriving, else
//      outbound. Ruling (lane B): a flight made by hand (no runway end, no plan) is still a departure from where it
//      stands, and a section names no field, so nothing is guessed (DES §2: no default field).
//   6. transit.
// The arrival field is the first known of: the landing or continue runway end's field (or the hold-short end's after a
// landing), the unique field of a taxi-in's hold-short ends, the approach's runway end's field, the clearance limit
// when it is a field (`lookups.towered(limit) !== null`), the clearance destination (the plan's destination as the
// record holds it, handoff "the destination is filled from the plan"), in a pattern the Position's one field (the pattern
// fact names no field; a Position with several reads none).
//
// A section the Position does not list is null (not shown), unless the Position holds the flight's control, is its agreed
// receiver or is asked to take it: that one always sees the strip, in the first section it lists (STATE-MODEL-PLAN-S3
// Task 4: nobody works an aircraft without a strip). `{ <section>: { groupBy: 'runwayEnd' } }` groups by
// `surface.values.runwayEnd`, else the one end of the `holdShort` list (a taxiing departure, R1 M5), else the null
// group. sortKey (Q28, `local`) is `<2-digit phase rank>:<9-digit id
// number>`: outbound PARKED < TAXIING < HOLDING_SHORT < LUAW < CLEARED_FOR_TAKEOFF < AIRBORNE; inbound CLEARED_TO_LAND
// < AIRBORNE < LANDED < TAXIING < HOLDING_SHORT < PARKED; transit by id alone (rank 00). Ruling (lane B): a state a
// section's order does not name ranks after the named ones, in the surface fact's state order. The controller's manual
// order is a view mark (Task 9) the client applies on top. `dimmed` is visibility.js dimmedAt (DES §6.1, Q25).

const surface = require('./facts/surface.js');
const { GROUND } = require('./facts/surface-values.js');
const { isOpen } = require('./requests.js');
const { dimmedAt } = require('./visibility.js');
const { departureFieldOf } = require('./world-reads.js');

const SECTIONS = Object.freeze(['outbound', 'inbound', 'transit']);
const ORDERS = Object.freeze({
  outbound: Object.freeze(['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'AIRBORNE']),
  inbound: Object.freeze(['CLEARED_TO_LAND', 'AIRBORNE', 'LANDED', 'TAXIING', 'HOLDING_SHORT', 'PARKED']),
  transit: null,
});

/** The pattern states of a flight that is coming (back) to land. */
const IN_PATTERN = Object.freeze(['INBOUND', 'IN_PATTERN', 'GO_AROUND', 'CLOSED_TRAFFIC']);

const isText = (x) => typeof x === 'string' && x.length > 0;
const onGround = (fl) => GROUND.includes(fl.facts.surface.state);
const inPattern = (fl) => !onGround(fl) && IN_PATTERN.includes(fl.facts.pattern?.state);

/** Arriving (see the head, 1). */
function arriving(fl) {
  const { state, values: v } = fl.facts.surface;
  return ['CLEARED_TO_LAND', 'LANDED'].includes(state) || (state === 'AIRBORNE' && v.continue === true)
    || v.afterLanding === true || isText(fl.facts.lateral?.values?.approach?.runwayEnd) || inPattern(fl);
}

/** The one field `ends` name, or null (none, or several). */
function oneFieldOf(ends, lookups) {
  const fields = [...new Set(ends.map(e => lookups.fieldOf(e)).filter(isText))];
  return fields.length === 1 ? fields[0] : null;
}

/** The arrival field (see the head), or null; `fields` are the Position's. */
function arrivalField(fl, lookups, fields) {
  const { state, values: v } = fl.facts.surface;
  const landingEnd = ['CLEARED_TO_LAND', 'LANDED'].includes(state) || (state === 'AIRBORNE' && v.continue === true)
    || v.afterLanding === true ? v.runwayEnd : null;
  const clearance = fl.facts.clearance?.values ?? {};
  const limit = isText(clearance.limit) && lookups.towered(clearance.limit) !== null ? clearance.limit : null;
  const approachEnd = fl.facts.lateral?.values?.approach?.runwayEnd ?? null;
  return [
    isText(landingEnd) ? lookups.fieldOf(landingEnd) : null,
    v.afterLanding === true ? oneFieldOf(v.holdShort, lookups) : null,
    isText(approachEnd) ? lookups.fieldOf(approachEnd) : null,
    limit,
    clearance.destination,
    inPattern(fl) && fields.length === 1 ? fields[0] : null,
  ].find(isText) ?? null;
}

/** Control is held by a Position of `positionId`'s Facility (see the head, 2). */
function heldWithin(fl, positionId, lookups) {
  const c = fl.facts.control;
  if (c.state === 'NONE') return false;
  const mine = lookups.facilityOf(positionId);
  return isText(mine) && lookups.facilityOf(c.values.holder) === mine;
}

/** The open `control agree` request on `fl` whose `end` ('to' or 'from') is `positionId`, or undefined. */
const openOffer = (world, fl, end, positionId) => Object.values(world.requests).find(r => r.subjectId === fl.id && isOpen(r)
  && r.fact === 'control' && r[end] === positionId && r.transition.kind === 'agree');

/** `positionId` holds the flight's control, or is its plan target while control is NONE (see the head, 2b). */
function worksOnGround(fl, positionId, lookups) {
  const c = fl.facts.control;
  return c.state === 'NONE' ? lookups.planTarget(fl.id) === positionId : c.values.holder === positionId;
}

/** The flow of the route that brings control to `positionId`, or that it hands the flight on (see the head, 4), or null. */
function routeFlow(world, fl, positionId) {
  const c = fl.facts.control;
  const agreed = c.state === 'TRANSFER_AGREED' ? c.values.route : null;
  const holds = c.state !== 'NONE' && c.values.holder === positionId;
  const route = (c.state === 'TRANSFER_AGREED' && c.values.receiving?.position === positionId ? agreed : null)
    ?? openOffer(world, fl, 'to', positionId)?.transition.args?.route
    ?? (holds ? agreed ?? openOffer(world, fl, 'from', positionId)?.transition.args?.route ?? c.values.movedVia : null);
  return route && SECTIONS.includes(route.flow) ? route.flow : null;
}

/** The runway end a flight is grouped under (see the head): its runwayEnd, else its one hold-short end, else null. */
function groupEndOf(fl) {
  const { runwayEnd, holdShort } = fl.facts.surface.values;
  if (isText(runwayEnd)) return runwayEnd;
  const ends = [...new Set((Array.isArray(holdShort) ? holdShort : []).filter(isText))];
  return ends.length === 1 ? ends[0] : null;
}

/** The section name of `fl` at `positionId` (see the head, 1-6). */
function placement(world, fl, positionId, lookups) {
  const fields = lookups.fieldsOf(positionId);
  const isMine = (f) => isText(f) && fields.includes(f);
  const comingIn = arriving(fl);
  const arrival = arrivalField(fl, lookups, fields);
  if (comingIn && isMine(arrival)) return 'inbound';
  const departure = comingIn ? null : departureFieldOf(world, fl.id, lookups);
  const flow = routeFlow(world, fl, positionId);
  if (flow && !onGround(fl) && isText(departure) && departure === arrival) return flow;
  if (isMine(departure) && (onGround(fl) || heldWithin(fl, positionId, lookups))) return 'outbound';
  if (!comingIn && onGround(fl) && worksOnGround(fl, positionId, lookups)) return 'outbound';
  if (isMine(arrival)) return 'inbound';
  if (flow) return flow;
  const unread = comingIn ? !isText(arrival) : !isText(departure);
  if (onGround(fl) && fields.length > 0 && unread) return comingIn ? 'inbound' : 'outbound';
  return 'transit';
}

/** `positionId` works the flight or is asked to: control's holder, its agreed receiver, the addressee of an open offer. */
function works(world, fl, positionId) {
  const c = fl.facts.control;
  return (c.state !== 'NONE' && c.values.holder === positionId) || c.values.receiving?.position === positionId
    || openOffer(world, fl, 'to', positionId) !== undefined;
}

/** The list entries of the facility file as `{ name, groupBy }`. */
const entriesOf = (sections) => (Array.isArray(sections) ? sections : []).map(e => (typeof e === 'string'
  ? { name: e, groupBy: null } : { name: Object.keys(e)[0], groupBy: Object.values(e)[0]?.groupBy ?? null }));

/** The phase rank of `state` in `section` (see the head). */
function rankOf(section, state) {
  const order = ORDERS[section];
  if (order === null) return 0;
  const i = order.indexOf(state);
  return i >= 0 ? i : order.length + surface.states.indexOf(state);
}

/**
 * The sort key of a flight in a section (Q28).
 * @throws when the id carries no number (S4: flight ids are `f<n>`)
 */
function sortKeyOf(section, fl) {
  const m = /(\d+)$/.exec(fl.id);
  if (!m) throw new Error(`sections: flight id ${fl.id} has no number (S4)`);
  return `${String(rankOf(section, fl.facts.surface.state)).padStart(2, '0')}:${m[1].padStart(9, '0')}`;
}

/**
 * @param {object} world
 * @param {string} flightId
 * @param {string} positionId
 * @param {{ lookups: object }} ctx
 * @param {Array<string|object>} sections the Position's list from the facility file (`directory.sectionsOf`)
 * @returns {{ section, group, sortKey, dimmed } | null} null: an unknown or ENDED flight, or a section the Position does
 *   not list
 */
function sectionOf(world, flightId, positionId, ctx, sections) {
  const fl = typeof flightId === 'string' && Object.hasOwn(world.flights, flightId) ? world.flights[flightId] : null;
  if (!fl || fl.life.state !== 'ACTIVE') return null;
  const entries = entriesOf(sections);
  const placed = placement(world, fl, positionId, ctx.lookups);
  const entry = entries.find(e => e.name === placed) ?? (works(world, fl, positionId) ? entries[0] : undefined);
  if (!entry) return null;
  const section = entry.name;
  const group = entry.groupBy === 'runwayEnd' ? groupEndOf(fl) : null;
  return { section, group, sortKey: sortKeyOf(section, fl), dimmed: dimmedAt(world, flightId, positionId, ctx) };
}

module.exports = { SECTIONS, sectionOf };
