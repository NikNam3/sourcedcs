'use strict';

// The record a formation split makes for a leaving member (docs/wip/DES-STATE-MODEL.md §11; STATE-MODEL-PLAN-S1 Task 13
// row 20; questions.md Q24; H207): the member's stored identity (callsign, aircraft, beacon, bindings, kept by the join),
// the lead's facts as they stand, each at version 0, control held by the lead's holder (NONE when nobody holds the
// lead; an agreed transfer is not carried over: the new record is a new flight), and plan NONE (STATE-MODEL-PLAN-S2 S8;
// 2-1-13: a formation is one flight on the lead's plan, which stays the lead's; the element has no filed plan of its
// own, and its own clearance is a later entry: the lead's is copied until then, without the lead's code: 2-1-13 b). Flight.planRef is null. The engine calls it once per member of a `create` effect,
// with an id from ctx.nextId('f').
// The member's beacon was released at the join (store/codes.js) and may be another flight's by now: when another ACTIVE
// flight holds it (world-reads.js codeHeldBy, which the engine asks) the element starts with no code (`beacon: null`)
// and the controller assigns one (2-1-13 b; ADR 0175 §7: two flights never bind one code; end review R3a M5).

const { FLIGHT_FACTS } = require('../facts/index.js');
const { initialOf } = require('../fact-kit.js');

/**
 * @param {{ flightId, callsign, aircraft, beacon, bindings }} member a `create` effect's member
 * @param {object} lead the lead's Flight
 * @param {string} id the new record's id
 * @param {boolean} beaconTaken another ACTIVE flight holds the member's beacon now (see the head)
 * @returns {object} Flight, life ACTIVE
 */
function splitRecord(member, lead, id, beaconTaken) {
  if (typeof beaconTaken !== 'boolean') throw new Error('splitRecord: beaconTaken must be a boolean');
  if (typeof id !== 'string' || !id) throw new Error('splitRecord: id must be a non-empty string');
  const facts = {};
  for (const [name, fact] of Object.entries(lead.facts)) facts[name] = { state: fact.state, values: structuredClone(fact.values), version: 0 };
  const holder = lead.facts.control?.values?.holder ?? undefined;
  facts.control = { ...initialOf(FLIGHT_FACTS.control, holder ? { holder } : {}), version: 0 };
  facts.plan = { ...initialOf(FLIGHT_FACTS.plan), version: 0 };
  // 2-1-13 b: the element gets its own code; only the lead squawks the formation's (2-1-13 a). Its bound code is its
  // own beacon until a code is assigned (questions.md Q35; mid review R1 I4).
  facts.clearance.values.code = null;
  return { kind: 'flight', id, callsign: member.callsign, aircraft: { ...member.aircraft }, beacon: beaconTaken ? null : member.beacon,
    bindings: { ...member.bindings }, planRef: null, life: { state: 'ACTIVE' }, facts };
}

module.exports = { splitRecord };
