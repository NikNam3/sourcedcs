'use strict';

// The flights a PAR works (docs/adr/0190, V26-PLAN-PAR §4.5). Pure: the world and the directory are passed in.
//
// A flight is worked on runway end E when it is ACTIVE, airborne (its surface is not on the ground: surface-values.js
// GROUND), its lateral carries an approach to E (APPROACH_CLEARED, kept through MISSED_APPROACH and CLIMB_OUT,
// lateral.js) and E has a PAR, and a PAR of E's field holds its control or is handing it on or receiving it: control HELD
// by, or TRANSFER_AGREED from or to, a Position with the PAR role (roles.js ROLES.PAR) that works E's field
// (`fieldsOf`, Q16). Any approach type ([SOURCE-DEFINED]: the scope shows whatever flies down its runway's final; the
// words differ, BD being a PAR approach's only, vertical.js). Nothing here decides who may talk to the flight: that is the record's.

const { ROLES } = require('../efsp/authority/roles.js');
const { GROUND } = require('../flight/facts/surface-values.js');

const WITH_APPROACH = Object.freeze(['APPROACH_CLEARED', 'MISSED_APPROACH', 'CLIMB_OUT']);

/** The PAR Positions among `positions` that work `field`. */
const parsOf = (positions, field, directory) =>
  positions.filter(p => typeof p === 'string' && directory.roleOf(p) === ROLES.PAR && directory.fieldsOf(p).includes(field));

/** The Positions a flight's control names: the holder, and the receiver while TRANSFER_AGREED. */
function controlPositions(control) {
  if (control?.state === 'HELD') return [control.values.holder];
  if (control?.state === 'TRANSFER_AGREED') return [control.values.holder, control.values.receiving?.position];
  return [];
}

/**
 * @param {object} world the flight world
 * @param {object} directory roleOf, fieldsOf, fieldOf, parOf
 * @returns {Map<string, {flightId: string, positionIds: string[]}[]>} runway end -> its worked flights, in flight id
 *   order; `positionIds` the PAR hats that hold or receive the flight (one, or two while a PAR hands to another PAR)
 */
function workedFlights(world, directory) {
  const out = new Map();
  for (const f of Object.values(world.flights)) {
    if (f.life?.state !== 'ACTIVE') continue;
    if (GROUND.includes(f.facts.surface?.state)) continue;
    const lat = f.facts.lateral;
    const end = WITH_APPROACH.includes(lat?.state) ? lat.values.approach?.runwayEnd ?? null : null;
    if (end === null || !directory.parOf(end)) continue;
    const positionIds = [...new Set(parsOf(controlPositions(f.facts.control), directory.fieldOf(end), directory))];
    if (positionIds.length === 0) continue;
    if (!out.has(end)) out.set(end, []);
    out.get(end).push({ flightId: f.id, positionIds });
  }
  for (const list of out.values()) list.sort((a, b) => (a.flightId < b.flightId ? -1 : a.flightId > b.flightId ? 1 : 0));
  return out;
}

module.exports = { workedFlights };
