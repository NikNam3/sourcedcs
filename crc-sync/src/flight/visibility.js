'use strict';

// Who a flight is visible to (docs/wip/DES-STATE-MODEL.md §5.1, §6.1, §11 "When a Position sees a flight";
// STATE-MODEL-PLAN-S2 Task 5; questions.md Q25, Q27). Pure, over the world and the Lookups.
//
// A Position is a **party** of an ACTIVE flight when (DES §5.1 "holds or is offered radar identification, control or
// frequency, is the target of a request or relation, or the flight's plan routes to it"):
//   radarId      it identified the flight: `identifiedBy`, IDENTIFIED or CONTACT_LOST (5-3-7 a, b); TERMINATED ends it
//                (5-1-9; DES §5.2 vfrService "ends this Position's party-ness")
//   control      it holds control (HELD, TRANSFER_AGREED) or is the receiving Position (TRANSFER_AGREED) (5-4-5, 2-1-15)
//   frequency    the frequency was sent to it or the flight is on it: `position` in SENT, ON_FREQUENCY, and LOST (the
//                flight was on its frequency when it went silent, 10-4-1, 5-2-4) (2-1-17)
//   request      it is the `to` or the `from` (a Position, not 'pilot' or 'system') of an open request on the flight; the
//                radar handoff offer is the open `control agree` request to the receiver (5-4-5, H205; DES §5.4, §11)
//   relation     it is a Position party (`positionId`) of a relation the flight is a flight party of, while the relation
//                is live: its module still has an end step for it (`onFlightEnded` answers one; an ended relation
//                answers null, engine/end.js) (DES §5.5)
//   plan         it is `lookups.planTarget(flightId)` while nobody controls the flight (plan posting, ADR 0175: a filed
//                plan is never unseen). Once somebody holds it, the target has given it on and lists it no more
//   runway       it owns the runway of the end the flight is CLEARED_TO_LAND or LANDED on (`lookups.runwayOwner` of the
//                end's field): "a clearance to land means that appropriate separation on the landing runway will be
//                ensured" (3-10-5 g NOTE), the tower's, whoever issued it. A PAR arrival's clearance comes from the tower
//                by landline and is recorded by the final controller (ADR 0190), so the tower keeps it in its list until
//                it is off the runway (V26-PLAN-PAR Q6)
// An ENDED flight, a place and an unknown id have no party. `partiesOf` is "party by the facts" (Q27): a Facility's
// dismissal is the store's view mark and is applied above it (Task 10's no-party check, Task 12's session view).
//
// seesFlight / visibleTo answer for one Position: a Position sees a flight it is a party of (DES §11: "a route's
// receiver sees a flight when a transfer to it is proposed or a request addressed to it opens; AP sees a departure at
// its release request ... never at clearance"). facilitiesSeeing answers DES §5.1's Facility level ("a Facility sees a
// flight when one of its Positions is a party"; the brief's "a Facility sees what any of its Positions sees").
//
// dimmedAt (DES §6.1 "a flight that left a Position stays, dimmed, until control has moved, then leaves"; Q25): the
// holder while control is TRANSFER_AGREED to someone else, unless an open request on the flight is addressed to it (a
// flight still waiting for its answer is still its work: Ruling (lane B), 2-1-18), or the flight is on the ground at a
// field whose runway the holder owns (`lookups.runwayOwner`): a departure handed off at AIRBORNE has not left the
// tower, which still lines it up and clears it for takeoff (mid review R1 M1; 3-9-4, 3-9-6). The field a ground
// flight is at is facts/surface-field.js groundFieldOf (R1 I2: its end's, its hold-short list's, its departure field).
// Once control moves, the old
// holder is a party only through its other links, shown undimmed, or not at all.

const { RELATIONS } = require('./relations/index.js');
const { groundFieldOf } = require('./facts/surface-field.js');
const { isOpen, compareIds } = require('./requests.js');

const isText = (x) => typeof x === 'string' && x.length > 0;
const activeFlight = (world, id) => {
  const fl = typeof id === 'string' && Object.hasOwn(world.flights, id) ? world.flights[id] : null;
  return fl && fl.life.state === 'ACTIVE' ? fl : null;
};

/** The open requests on `flightId`. */
const openRequestsOn = (world, flightId) => Object.values(world.requests).filter(r => r.subjectId === flightId && isOpen(r));

/** The relations `flightId` is a flight party of and that are still live for it (see the head). */
function liveRelationsOf(world, flightId) {
  return Object.values(world.relations).filter(r => r.parties.some(p => p.flightId === flightId)
    && Object.hasOwn(RELATIONS, r.kind) && RELATIONS[r.kind].onFlightEnded(r, flightId) !== null);
}

/** Every Position a fact of `fl` names as a party, with the fact's reason (radarId, control, receiving, frequency). */
function factLinks(fl) {
  const { radarId, control, frequency } = fl.facts;
  const out = [];
  if (radarId && ['IDENTIFIED', 'CONTACT_LOST'].includes(radarId.state)) out.push([radarId.values.identifiedBy, 'radarId']);
  if (control && control.state !== 'NONE') out.push([control.values.holder, 'control']);
  if (control && control.state === 'TRANSFER_AGREED') out.push([control.values.receiving?.position, 'receiving']);
  if (frequency && frequency.state !== 'NONE') out.push([frequency.values.position, 'frequency']);
  return out;
}

/** The runway owner of the end `fl` is cleared to land or landed on (the `runway` reason, see the head). */
function runwayLinks(fl, lookups) {
  const s = fl.facts.surface;
  if (!s || !['CLEARED_TO_LAND', 'LANDED'].includes(s.state) || !isText(s.values.runwayEnd)) return [];
  const field = lookups.fieldOf(s.values.runwayEnd);
  return isText(field) ? [[lookups.runwayOwner(field), 'runway']] : [];
}

/**
 * Why each Position is a party of an ACTIVE flight: `{ positionId, reason }`, one per link, sorted. A reason names the
 * link: `radarId`, `control`, `receiving`, `frequency`, `request <id>`, `relation <id>`, `plan`, `runway`. The store compares
 * them before and after an item (questions.md Q27: a dismissal is cleared by a party reason the Position did not have
 * before, such as a new request).
 * @returns {{ positionId: string, reason: string }[]}
 */
function partyLinks(world, flightId, ctx) {
  const fl = activeFlight(world, flightId);
  if (!fl) return [];
  const { lookups } = ctx;
  const named = [
    ...factLinks(fl),
    ...openRequestsOn(world, flightId).flatMap(r => [[r.to, `request ${r.id}`], [r.from, `request ${r.id}`]]),
    ...liveRelationsOf(world, flightId).flatMap(r => r.parties.map(p => [p.positionId, `relation ${r.id}`])),
    ...(fl.facts.control.state === 'NONE' ? [[lookups.planTarget(flightId), 'plan']] : []),
    ...runwayLinks(fl, lookups),
  ];
  const seen = new Set();
  const out = [];
  for (const [positionId, reason] of named) {
    const key = `${positionId} ${reason}`;
    if (!isText(positionId) || !lookups.isPosition(positionId) || seen.has(key)) continue;
    seen.add(key);
    out.push({ positionId, reason });
  }
  return out.sort((a, b) => (a.positionId === b.positionId ? (a.reason < b.reason ? -1 : 1) : (a.positionId < b.positionId ? -1 : 1)));
}

/**
 * The party Positions of an ACTIVE flight, sorted (see the head).
 * @param {object} world
 * @param {string} flightId
 * @param {{ lookups: object }} ctx
 * @returns {string[]}
 */
function partiesOf(world, flightId, ctx) {
  return [...new Set(partyLinks(world, flightId, ctx).map(l => l.positionId))].sort();
}

/** @returns {boolean} the Position is a party of the ACTIVE flight */
function seesFlight(world, flightId, positionId, ctx) {
  return isText(positionId) && partiesOf(world, flightId, ctx).includes(positionId);
}

/** @returns {string[]} the ids of the flights the Position sees, in id order */
function visibleTo(world, positionId, ctx) {
  return Object.keys(world.flights).filter(id => seesFlight(world, id, positionId, ctx)).sort(compareIds);
}

/** @returns {string[]} the Facilities one of whose Positions is a party of the flight, sorted (DES §5.1) */
function facilitiesSeeing(world, flightId, ctx) {
  const ids = partiesOf(world, flightId, ctx).map(p => ctx.lookups.facilityOf(p)).filter(isText);
  return [...new Set(ids)].sort();
}

/** @returns {boolean} the Position is shown the flight dimmed (see the head) */
function dimmedAt(world, flightId, positionId, ctx) {
  const fl = activeFlight(world, flightId);
  const control = fl?.facts.control;
  if (!control || control.state !== 'TRANSFER_AGREED' || control.values.holder !== positionId) return false;
  if (control.values.receiving?.position === positionId) return false;
  if (!seesFlight(world, flightId, positionId, ctx)) return false;
  const field = groundFieldOf(world, flightId, ctx.lookups);
  if (field !== null && ctx.lookups.runwayOwner(field) === positionId) return false;
  return !openRequestsOn(world, flightId).some(r => r.to === positionId);
}

module.exports = { partyLinks, partiesOf, seesFlight, visibleTo, facilitiesSeeing, dimmedAt, openRequestsOn, liveRelationsOf };
