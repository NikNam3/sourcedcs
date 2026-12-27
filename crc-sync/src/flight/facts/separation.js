'use strict';

// Separation, computed (docs/wip/DES-STATE-MODEL.md §5.2 separation; H209, H212, H213; STATE-MODEL-PLAN-S1 Task 11).
// Not a machine and not registered: the one place that says the regime and the responsible Position, read from the
// flight's rules and control (and the route control moved by) and the relations in their active state whose other
// flight parties are ACTIVE. The first rule that holds answers:
//   0. dueRegard DUE_REGARD -> DUE_REGARD, nobody (1-2-1: he keeps his own distance)
//   1. rules VFR -> VFR, nobody (see and avoid); SVFR -> ATC by the control holder (7-5-3 a: nonradar or visual)
//   2. a RECORDED marsa with this flight -> MARSA, the control holder for everyone else (2-1-11)
//   3. an APPLIED visualSep with this flight -> VISUAL (7-2-1): its Position party; else tower-applied -> the holder of
//      its `flight` party (the strip the tower applied it on), pilot-applied -> nobody (the pilot)
//   4. control NONE released to an outside agency -> ATC, no CRC Position, the agency named (H213)
//   5. control moved by an inbound route from an approach (ROLES.AP) or Center (ROLES.CTR) to a tower (ROLES.LC), the
//      route without `separation: 'receiver'` -> ATC by the route's sender: the approach keeps radar separation of
//      radar arrivals (5-9-5, H209)
//   6. otherwise ATC by the control holder (nobody when nobody holds it; P/CG TRANSFER OF CONTROL)
// USING_AGENCY (7610.14 8-1-10 c) comes with the tactical machine (DES §10b); no rule answers it yet.

const { ROLES } = require('../../facility/roles.js');
const { compareIds } = require('../requests.js');

const REGIMES = Object.freeze(['ATC', 'VISUAL', 'MARSA', 'VFR', 'USING_AGENCY', 'DUE_REGARD']);
const ARRIVAL_SENDERS = Object.freeze([ROLES.AP, ROLES.CTR]);

const answer = (regime, responsible = null, outside = null) => ({ regime, responsible, outside });
const isActive = (world, id) => Object.hasOwn(world.flights, id) && world.flights[id].life.state === 'ACTIVE';
const holderOf = (flight) => flight?.facts?.control?.values?.holder ?? null;

/** The relations of `kind` in `state` that name `flightId` and at least one other ACTIVE flight. */
function activeRelations(world, kind, state, flightId) {
  return Object.values(world.relations).filter((r) => {
    if (r.kind !== kind || r.state !== state) return false;
    const flights = r.parties.filter(p => p.flightId !== undefined);
    return flights.some(p => p.flightId === flightId)
      && flights.some(p => p.flightId !== flightId && isActive(world, p.flightId));
  });
}

/** Who keeps visual separation of one APPLIED visualSep (7-2-1 a tower, b pilot). */
function visualResponsible(world, relation) {
  const position = relation.parties.find(p => p.positionId !== undefined);
  if (position) return position.positionId;
  if (relation.values.by !== 'tower') return null;
  const applied = relation.parties.find(p => p.role === 'flight');
  return applied ? holderOf(world.flights[applied.flightId]) : null;
}

/** A Position over the pilot; between Positions, the newest relation (ids in opening order, R4). */
function visualAnswer(world, relations) {
  const named = relations.map(r => ({ id: r.id, who: visualResponsible(world, r) })).filter(x => x.who !== null);
  named.sort((a, b) => compareIds(a.id, b.id));
  return answer('VISUAL', named.length ? named[named.length - 1].who : null);
}

/** The route's sender when control moved by it to a tower that does not take radar separation with it (5-9-5). */
function approachKeeps(control, lookups) {
  const via = control.values.movedVia;
  if (control.state !== 'HELD' || !via || via.flow !== 'inbound' || via.separation === 'receiver') return null;
  if (!ARRIVAL_SENDERS.includes(lookups.roleOf(via.from)) || lookups.roleOf(control.values.holder) !== ROLES.LC) return null;
  return via.from;
}

/**
 * The flight's separation regime and responsible Position.
 * @param {object} flight the Flight record
 * @param {object} world the World (relations, the other flights)
 * @param {object} lookups Lookups (roleOf)
 * @returns {{ regime: string, responsible: string|null, outside: string|null }}
 */
function computeSeparation(flight, world, lookups) {
  const rules = flight.facts.rules.state;
  const control = flight.facts.control;
  const holder = holderOf(flight);
  if (flight.facts.dueRegard?.state === 'DUE_REGARD') return answer('DUE_REGARD');
  if (rules === 'VFR') return answer('VFR');
  if (rules === 'SVFR') return answer('ATC', holder);
  if (activeRelations(world, 'marsa', 'RECORDED', flight.id).length) return answer('MARSA', holder);
  const visual = activeRelations(world, 'visualSep', 'APPLIED', flight.id);
  if (visual.length) return visualAnswer(world, visual);
  if (control.state === 'NONE' && control.values.outside) return answer('ATC', null, control.values.outside);
  const sender = approachKeeps(control, lookups);
  return answer('ATC', sender ?? holder);
}

module.exports = { REGIMES, computeSeparation };
