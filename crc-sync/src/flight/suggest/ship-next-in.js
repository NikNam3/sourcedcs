'use strict';

// The next word in the line of each jet that comes back to a ship, for MARSHAL to say with one press, as ship-next.js is for those that leave. A
// proposal: nothing is done until a controller says it. Each is tried on the engine. Pure.
//   nextIn(world, ship, ctx) -> { aircraft id: { on, word, isAsked } }    ctx { now, lookups }; the shape is ship-next.js's
//        Strike has it and it has no place in the stack: to Marshal
//        by eye (Case I), with its angels: to the tower (CV NATOPS 6.2)
//        else, with its angels and approach time: ESTB, then COMM, then to its approach, where it stays until it is aboard, also after a bolter (6.4)
// None for one nobody at the ship has, one in the zone, and one on its approach.

const { dryRun } = require('./index.js');
const { askedOf } = require('./ship-next.js');
const { typedName } = require('../grammar/index.js');
const { ROLES } = require('../../facility/roles.js');
const { caseOf } = require('../ship/reads.js');
const { isTimeOff, isWaiting } = require('../ship/waiting.js');
const { levelIn } = require('../ship/marshal-stack.js');
const { flightOfShipAircraft, shipAircraftOf } = require('../ship-aircraft/reads.js');

const REPORTS = Object.freeze({ CHECKED_IN: 'ESTB', ESTABLISHED: 'COMM' });
const APPROACHES = Object.freeze(['A', 'B']);   // the ship's approach Positions in the order of her file

/** `{ role, nth }` of who gets the flight next, `{ report }` what its pilot says next, or null. */
function stepOf(world, aircraft, role, isByEye) {
  const { state, values } = aircraft.facts.recovery;
  const isStacked = levelIn(world, aircraft) !== null;
  if (isWaiting(aircraft)) {
    if (values.zone) return null;
    if (!isStacked) return role === ROLES.CV_STRIKE ? { role: ROLES.CV_MARSHAL, nth: 0 } : null;
    if (isByEye) return { role: ROLES.CV_PRIFLY, nth: 0 };
    return values.approachAt === null || isTimeOff(world, aircraft) ? null : { report: REPORTS[state] };
  }
  const isWithMarshal = [ROLES.CV_STRIKE, ROLES.CV_MARSHAL].includes(role);
  return state === 'COMMENCED' && !isByEye && isWithMarshal && values.approach !== null ? { role: ROLES.CV_APP, nth: APPROACHES.indexOf(values.approach) } : null;
}

function nextOf(world, ship, aircraft, { now, lookups }) {
  const flight = flightOfShipAircraft(world, aircraft.id), holder = flight?.facts.control.values.holder ?? null;
  if (holder === null || !lookups.shipsOf(holder).includes(ship)) return null;
  const hers = (role) => lookups.positionsWithRole(role).filter(p => lookups.shipsOf(p).includes(ship));
  const step = stepOf(world, aircraft, lookups.roleOf(holder), caseOf(world, ship) === 1);
  if (step === null) return null;
  const all = Object.values(ROLES).flatMap(hers);
  const isTaken = (on, word, hat, hats) => { const out = dryRun(world, on, hat, hats, word, { now, lookups }, { anyHat: true }); return !out.refusal && out.changes; };
  if (step.report) return isTaken(aircraft.id, step.report, holder, all) ? { on: aircraft.id, word: step.report, isAsked: false } : null;
  const to = hers(step.role)[step.nth] ?? null;
  if (to === null || to === holder) return null;
  if (askedOf(world, flight) !== null) return { on: flight.id, word: askedOf(world, flight), isAsked: true };
  const word = typedName(to, 'frequency', { now, lookups, hat: holder });
  return isTaken(flight.id, word, holder, [holder]) ? { on: flight.id, word, isAsked: false } : null;
}

const nextIn = (world, ship, ctx) => Object.fromEntries(shipAircraftOf(world, ship).filter(a => a.facts.recovery.state !== 'NONE')
  .map(a => [a.id, nextOf(world, ship, a, ctx)]).filter(([, next]) => next !== null));

module.exports = { nextIn };
