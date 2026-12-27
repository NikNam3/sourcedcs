'use strict';

// Another callsign for the flight a ship aircraft flies as (`CS CHEVY11` on its row; ADR 0220). Pure.
//   rename { source, hat, sessionHats, rename: { subjectId, callsign } }   `subjectId` the ship aircraft's
// By those who may tie it to a flight (change.js). A filed plan's flight of that callsign that waits for its jet: the jet flies as that one, and
// the flight the system had made for it ends. Any other live flight's: CALLSIGN_IN_USE. A plan's own callsign is the plan's: it is amended there.
// Cause `{ subjectId, kind: 'rename' }`.

const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { callsignOf, callsignHolder } = require('../engine/callsigns.js');
const { draftOf, put } = require('../engine/world.js');
const { runDerived } = require('../engine/derive.js');
const { subjectOf } = require('../engine/step.js');
const { hatRefusal } = require('./change.js');
const { flightOfShipAircraft, isOnDeck } = require('./reads.js');
const { isWaiting } = require('./filed.js');

const CALLSIGN = /^[A-Z][A-Z0-9-]{1,11}$/;
const ROW = 'the jet flies as the filed flight (ADR 0220)';
const bad = (detail) => refuse('BAD_ARGS', { detail });

function rename(world, input, env) {
  const keys = checkArgs(input.rename, { required: ['subjectId', 'callsign'] });
  if (keys) return keys;
  const aircraft = subjectOf(world, input.rename.subjectId), callsign = callsignOf(input.rename.callsign);
  if (aircraft.refusal) return aircraft;
  if (aircraft.kind !== 'shipAircraft') return refuse('UNKNOWN_SUBJECT', { detail: `${aircraft.id} is not a ship aircraft` });
  const no = hatRefusal(input, aircraft.ship, env.ctx.lookups);
  if (no) return no;
  if (!CALLSIGN.test(callsign ?? '')) return bad('not a callsign');
  const flight = flightOfShipAircraft(world, aircraft.id);
  if (flight === null) return bad('it has no flight');
  if (flight.planRef !== null || flight.facts.plan.values.planRef) return bad('its plan is filed: amend the plan');
  const cause = { subjectId: aircraft.id, kind: 'rename' }, other = callsignHolder(world, callsign, flight.id);
  if (!other) return { draft: put(draftOf(world), { type: 'callsign', subjectId: flight.id }, { callsign }), subjectId: aircraft.id, cause };
  if (!isOnDeck(world, aircraft) || !isWaiting(world, world.flights[other])) return refuse('CALLSIGN_IN_USE', { heldBy: other, detail: callsign });
  const derived = [{ link: { subjectId: aircraft.id, flightId: other } }, { life: { subjectId: flight.id, state: 'ENDED', reason: 'DROPPED' } }];
  const draft = runDerived(draftOf(world), derived.map(d => ({ row: ROW, ...d })), env, 0);
  return draft.refusal ? draft : { draft, subjectId: aircraft.id, cause };
}

module.exports = { rename };
