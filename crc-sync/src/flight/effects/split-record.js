'use strict';

// The record a formation split makes for a leaving member (docs/wip/DES-STATE-MODEL.md §11; STATE-MODEL-PLAN-S1 Task 13
// row 20; questions.md Q24; H207): the member's stored identity (callsign, aircraft, beacon, bindings, kept by the join),
// the lead's facts as they stand, each at version 0, and control held by the lead's holder (NONE when nobody holds
// the lead; an agreed transfer is not carried over: the new record is a new flight). Flight.planRef is null: the plan
// fact, copied from the lead, is the plan's one link (questions.md Q10). Task 14 calls it once per member of a
// `create` effect, with an id from ctx.nextId('f').

const { FLIGHT_FACTS } = require('../facts/index.js');
const { initialOf } = require('../fact-kit.js');

/**
 * @param {{ flightId, callsign, aircraft, beacon, bindings }} member a `create` effect's member
 * @param {object} lead the lead's Flight
 * @param {string} id the new record's id
 * @returns {object} Flight, life ACTIVE
 */
function splitRecord(member, lead, id) {
  if (typeof id !== 'string' || !id) throw new Error('splitRecord: id must be a non-empty string');
  const facts = {};
  for (const [name, fact] of Object.entries(lead.facts)) facts[name] = { state: fact.state, values: structuredClone(fact.values), version: 0 };
  const holder = lead.facts.control?.values?.holder ?? undefined;
  facts.control = { ...initialOf(FLIGHT_FACTS.control, holder ? { holder } : {}), version: 0 };
  return { kind: 'flight', id, callsign: member.callsign, aircraft: { ...member.aircraft }, beacon: member.beacon,
    bindings: { ...member.bindings }, planRef: null, life: { state: 'ACTIVE' }, facts };
}

module.exports = { splitRecord };
