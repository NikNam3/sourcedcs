'use strict';

// Making, linking and ending a ship aircraft (record.js): the engine's three inputs for it. Pure.
//   make   { source, hat?, sessionHats?, shipAircraft: { ship, side?, type?, unit?, flightId? } }
//   link   { source, hat?, sessionHats?, link: { subjectId, side?, unit?, flightId? } }   only the keys that change
//   end    { source, hat?, sessionHats?, end: { subjectId, reason } }   engine/end.js hands it here; the flight goes on
// Causes `{ subjectId, kind: 'create' | 'link' }` and `{ subjectId, kind: 'end', reason }`, as a flight's.
// A controller's hat must work the ship in one of WORKS_THEM: the handler lists a jet, STRIKE or MARSHAL checks one in, the Air
// Boss takes a visitor (state page rows O1, R1, R20). The world is not asked. One ACTIVE record for each DCS unit, and one
// for each side number at a ship: SHIP_AIRCRAFT_EXISTS.

const { ROLES } = require('../../facility/roles.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { hatProblem } = require('../authority.js');
const { notWriter } = require('../writer-control.js');
const { draftOf, put, freshId } = require('../engine/world.js');
const { subjectOf } = require('../engine/step.js');
const { newShipAircraft } = require('../record.js');
const { LINK_KEYS, linkOf, valuesProblem } = require('./record.js');
const { takenBy } = require('./reads.js');

const WORKS_THEM = Object.freeze([ROLES.CV_HANDLER, ROLES.CV_STRIKE, ROLES.CV_MARSHAL, ROLES.CV_PRIFLY]);
const REASONS = Object.freeze({ controller: Object.freeze(['DROPPED']), world: Object.freeze(['ABOARD', 'GONE', 'MISSION_RESET']) });

const bad = (detail) => refuse('BAD_ARGS', { detail });

/** Who may (see the head), or null. */
function hatRefusal(input, ship, lookups) {
  if (input.source === 'world') return null;
  if (input.source !== 'controller') return bad(`a ${input.source} does not change a ship aircraft`);
  const hat = hatProblem(input, lookups);
  if (hat) return hat;
  const may = (pos) => lookups.shipsOf(pos).includes(ship);
  if (WORKS_THEM.includes(lookups.roleOf(input.hat)) && may(input.hat)) return null;
  return notWriter(WORKS_THEM.flatMap(role => lookups.positionsWithRole(role)).filter(may));
}

/** Its values, its ship, its flight and that it is the only one, or null. */
function recordProblem(world, aircraft, lookups) {
  const values = valuesProblem(aircraft);
  if (values) return bad(values);
  if (!lookups.shipIds().includes(aircraft.ship)) return refuse('UNKNOWN_SUBJECT', { detail: aircraft.ship });
  if (aircraft.flightId !== null) {
    const flight = subjectOf(world, aircraft.flightId);
    if (flight.refusal) return flight;
    if (flight.kind !== 'flight') return refuse('UNKNOWN_SUBJECT', { detail: `${aircraft.flightId} is not a flight` });
  }
  const other = takenBy(world, aircraft);
  if (!other) return null;
  return refuse('SHIP_AIRCRAFT_EXISTS', { heldBy: other.id, detail: other.unit !== null && other.unit === aircraft.unit ? `unit ${other.unit}` : other.side });
}

function make(world, input, { ctx }) {
  const spec = input.shipAircraft;
  const keys = checkArgs(spec, { required: ['ship'], optional: ['type', ...LINK_KEYS] });
  if (keys) return keys;
  const wanted = { side: null, type: null, unit: null, flightId: null, ...spec, id: null };
  const no = recordProblem(world, wanted, ctx.lookups) ?? hatRefusal(input, spec.ship, ctx.lookups);
  if (no) return no;
  const id = freshId(ctx, 'sa', world.shipAircraft ?? {});
  const draft = put(draftOf(world), { type: 'record', subjectId: id }, newShipAircraft({ ...wanted, id }));
  return { draft, subjectId: id, cause: { subjectId: id, kind: 'create' } };
}

function relink(world, input, { ctx }) {
  const keys = checkArgs(input.link, { required: ['subjectId'], optional: LINK_KEYS });
  if (keys) return keys;
  const { subjectId, ...changes } = input.link;
  const aircraft = subjectOf(world, subjectId);
  if (aircraft.refusal) return aircraft;
  if (aircraft.kind !== 'shipAircraft') return refuse('UNKNOWN_SUBJECT', { detail: `${subjectId} is not a ship aircraft` });
  const hat = hatRefusal(input, aircraft.ship, ctx.lookups);
  if (hat) return hat;
  const next = { ...aircraft, ...changes };
  // the flight it has already may be a formation member's record, over since the join: only a new one is asked for
  const no = recordProblem(world, next.flightId === aircraft.flightId ? { ...next, flightId: null } : next, ctx.lookups);
  if (no) return no;
  return { draft: put(draftOf(world), { type: 'link', subjectId }, linkOf(next)), subjectId, cause: { subjectId, kind: 'link' } };
}

/** @param {object} aircraft the record `input.end.subjectId` names, ACTIVE */
function endOne(world, aircraft, input, { ctx }) {
  const { reason } = input.end;
  if (!(REASONS[input.source] ?? []).includes(reason)) return bad(`a ${input.source} does not end a ship aircraft ${reason}`);
  const no = hatRefusal(input, aircraft.ship, ctx.lookups);
  if (no) return no;
  const { id } = aircraft;
  return { draft: put(draftOf(world), { type: 'life', subjectId: id }, { state: 'ENDED', reason }), subjectId: id, cause: { subjectId: id, kind: 'end', reason } };
}

module.exports = { make, relink, endOne };
