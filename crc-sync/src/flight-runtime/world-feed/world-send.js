'use strict';

// The world feed's one way into the store (STATE-MODEL-PLAN-S2 Task 10): `store.apply` for each world input. A refused
// world event is logged once per flight and kind and not sent again while the flight's (or place's) fact is at the version it was
// refused at (never retried in a loop); a change to that fact, or a pass in which the event is no longer asked for,
// lets it try again. An end is judged against every fact of the flight: a change to any of them asks it again (end
// review R3a M6; Task 10).

const { recordOf } = require('../../flight/engine/world.js');

/** Every fact version of the flight, as one text: an end is asked again once any of them moves. */
const factVersions = (fl) => (fl ? Object.keys(fl.facts).sort().map(n => `${n}:${fl.facts[n].version}`).join(' ') : null);

/** What of a fact an input is about, when it holds several: a ship's windows (facts/place/air-plan.js), the jets and elevators of her deck (deck-jets.js). */
const PARTS = Object.freeze(['window', 'side', 'lift']);

/** The key of an input (its flight and kind, and of a relation which one) and the version it is judged against. */
function keyOf(world, input) {
  if (input.end) return { key: `${input.end.subjectId} end ${input.end.reason}`, version: factVersions(recordOf(world, input.end.subjectId)) };
  if (input.link) return { key: `${input.link.subjectId} link ${['flightId', 'unit', 'side', 'code'].map(k => input.link[k] ?? '').join(' ')}`, version: factVersions(recordOf(world, input.link.subjectId)) };
  if (input.shipAircraft) return { key: `${input.shipAircraft.ship} make ${input.shipAircraft.unit}`, version: null };
  if (input.create) {    // a flight for a ship aircraft (ship-aircraft.js)
    const { shipAircraft, callsign } = input.create;
    return { key: `${shipAircraft} create ${callsign}`, version: factVersions(recordOf(world, shipAircraft)) };
  }
  if (input.relation) {
    const { airspace = '', bookingId = '' } = input.args;
    const which = input.relationId ?? `${airspace} ${bookingId}`;
    return { key: `${input.subjectId} ${input.relation}.${input.kind} ${which}`, version: world.relations[input.relationId]?.version ?? null };
  }
  const fact = recordOf(world, input.subjectId)?.facts?.[input.fact];
  const which = PARTS.filter(k => input.args?.[k] !== undefined).map(k => ` ${input.args[k]}`).join('');
  return { key: `${input.subjectId} ${input.fact}.${input.kind}${which}`, version: fact ? fact.version : null };
}

/**
 * @param {{ store, log: { warn } }} deps
 * @returns {{ send(input): object|null, isHeldBack(input): boolean, endPass(): void }} send answers the item, or null (refused, or held back)
 */
function createWorldSend({ store, log }) {
  const refused = new Map(); // key -> the version it was refused at
  let asked = new Set();

  const isHeld = ({ key, version }) => refused.has(key) && refused.get(key) === version;

  /** Whether `send` would hold this one back; it counts as asked for. */
  function isHeldBack(input) {
    const k = keyOf(store.world(), input);
    asked.add(k.key);
    return isHeld(k);
  }

  function send(input) {
    const { key, version } = keyOf(store.world(), input);
    asked.add(key);
    if (isHeld({ key, version })) return null;
    const out = store.apply(input);
    if (out.ok) {
      refused.delete(key);
      return out.item;
    }
    refused.set(key, version);
    log.warn('flight world event refused', { event: key, refusal: out.refusal.refusal, detail: out.refusal.detail });
    return null;
  }

  /** The pass is over: an event it did not ask for may be tried again the next time it is asked. */
  function endPass() {
    for (const key of [...refused.keys()]) if (!asked.has(key)) refused.delete(key);
    asked = new Set();
  }

  return { send, isHeldBack, endPass };
}

module.exports = { createWorldSend };
