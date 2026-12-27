'use strict';

// The end of a ship aircraft (record.js), the engine's `end` input for one (engine/apply.js). Pure.
//   ABOARD     the world: it is in the wires. Its flight has landed once none of its aircraft is up any more, and the landing area is
//              foul for a moment. Marked AGAIN it is not over: it stands on the launch list again (state page O17). Else it ends, and
//              its flight with the last of them
//   A tanker that is GONE takes its flight along: nobody else flies it
//   DIVERTED   APPROACH, MARSHAL or the Air Boss: it goes to its divert field, its flight goes on (CV NATOPS 6.11)
//   DROPPED    a controller who works her aircraft (change.js) · GONE, MISSION_RESET  the world; the flight goes on
// LEFT is visitor.js's, IDENTIFIED join.js's. A jet nobody knew that is ABOARD may be one she waits for (doubt.js). Cause `{ subjectId, kind: 'end', reason }`; one that goes again `{ subjectId, kind: 'link' }`, since its record
// goes on.

const { ROLES } = require('../../facility/roles.js');
const { refuse, isRefusal } = require('../refusal.js');
const { input } = require('../effects/kit.js');
const { draftOf } = require('../engine/world.js');
const { runDerived } = require('../engine/derive.js');
const { endDerived } = require('../engine/end.js');
const { landingAreaOf } = require('../ship/reads.js');
const { isTanker } = require('../ship/tankers.js');
const { isOnDeck, isUp, flightOfShipAircraft, shipAircraftOfFlight } = require('./reads.js');
const { doubted, settled } = require('./doubt.js');
const { over, leftOnDeck } = require('./over.js');
const { WORKS_THEM, hatRefusal } = require('./change.js');

const WHO = Object.freeze({ DROPPED: WORKS_THEM, DIVERTED: Object.freeze([ROLES.CV_APP, ROLES.CV_MARSHAL, ROLES.CV_PRIFLY]) });
const OF_THE_WORLD = Object.freeze(['ABOARD', 'GONE', 'MISSION_RESET']);
const ROW = 'end of a ship aircraft (ADR 0220)';

function reasonProblem({ source, end: { reason } }) {
  const known = source === 'world' ? OF_THE_WORLD.includes(reason) : source === 'controller' && Object.hasOwn(WHO, reason);
  return known ? null : refuse('BAD_ARGS', { detail: `a ${source} does not end a ship aircraft ${reason}` });
}

/** It is in the wires: what its flight, the deck and the launch list say then. */
function landedDerived(world, aircraft) {
  const { id, ship, facts } = aircraft;
  const flight = flightOfShipAircraft(world, id);
  const isLastUp = flight !== null && isUp(flight) && shipAircraftOfFlight(world, flight.id).every(a => a.id === id || isOnDeck(world, a));
  const again = facts.recovery.values.again;
  return [
    ...(again ? [input(id, 'recovery', 'over'), ...(facts.launch.state === 'NONE' ? [] : [input(id, 'launch', 'leave')]), input(id, 'launch', 'list')] : over(world, aircraft, 'ABOARD')),
    ...(isLastUp ? [{ input: { source: 'world', subjectId: flight.id, fact: 'surface', kind: 'landed', args: { landingType: 'FULL_STOP' } } }] : []),
    ...doubted(world, aircraft),
    ...(landingAreaOf(world, ship) === 'READY' ? [input(ship, 'landingArea', 'landed')] : []),
  ];
}

/** @returns {{ draft, subjectId, cause } | Refusal} */
function endShipAircraft(world, aircraft, given, env) {
  const { id, ship, facts } = aircraft;
  const { reason } = given.end;
  const no = reasonProblem(given) ?? hatRefusal(given, ship, env.ctx.lookups, WHO[reason])
    ?? (reason === 'DIVERTED' && isOnDeck(world, aircraft) ? refuse('BAD_TRANSITION', { detail: 'it is on deck' }) : null);
  if (no) return no;
  const run = (draft, derived) => runDerived(draft, derived.map(d => ({ row: ROW, ...d })), env, 0);
  if (reason !== 'ABOARD') {
    let draft = run(draftOf(world), [...leftOnDeck(world, [id]), ...over(world, aircraft, reason), ...(reason === 'DIVERTED' ? [] : settled(world, aircraft))]);
    const flight = reason === 'GONE' && isTanker(aircraft) ? flightOfShipAircraft(world, id) : null;
    if (flight && !isRefusal(draft)) draft = run(draft, endDerived(draft.world, flight.id, reason));
    return isRefusal(draft) ? draft : { draft, subjectId: id, cause: { subjectId: id, kind: 'end', reason } };
  }

  const flight = flightOfShipAircraft(world, id);
  let draft = run(draftOf(world), landedDerived(world, aircraft));
  if (isRefusal(draft)) return draft;
  if (facts.recovery.values.again) return { draft, subjectId: id, cause: { subjectId: id, kind: 'link' } };
  if (flight && shipAircraftOfFlight(draft.world, flight.id).length === 0) draft = run(draft, endDerived(draft.world, flight.id, 'ABOARD'));
  return isRefusal(draft) ? draft : { draft, subjectId: id, cause: { subjectId: id, kind: 'end', reason } };
}

module.exports = { endShipAircraft };
