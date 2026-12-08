'use strict';

// The world feed's one way into the store (STATE-MODEL-PLAN-S2 Task 10): `store.apply` for each world input. A refused
// world event is logged once per flight and kind and not sent again while the flight's fact is at the version it was
// refused at (never retried in a loop); a change to that fact, or a pass in which the event is no longer asked for,
// lets it try again.

/** The key of an input (its flight and kind) and the version it is judged against. */
function keyOf(world, input) {
  if (input.end) return { key: `${input.end.subjectId} end ${input.end.reason}`, version: null };
  const fact = world.flights[input.subjectId]?.facts?.[input.fact];
  return { key: `${input.subjectId} ${input.fact}.${input.kind}`, version: fact ? fact.version : null };
}

/**
 * @param {{ store, log: { warn } }} deps
 * @returns {{ send(input): object|null, endPass(): void }} send answers the item, or null (refused, or held back)
 */
function createWorldSend({ store, log }) {
  const refused = new Map(); // key -> the version it was refused at
  let asked = new Set();

  function send(input) {
    const { key, version } = keyOf(store.world(), input);
    asked.add(key);
    if (refused.has(key) && refused.get(key) === version) return null;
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

  return { send, endPass };
}

module.exports = { createWorldSend };
