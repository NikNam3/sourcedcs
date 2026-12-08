'use strict';

// The plan loop's two tables, kept in flight-world.json beside the world (STATE-MODEL-PLAN-S2 P6, questions.md Q39;
// Task 11 fills them):
//   outbox     the SOT status sends not yet made: `list()`, `add(entry) -> id` (an `o<n>` id from the one counter, S4),
//              `remove(id) -> boolean`. An entry is the sender's object; it carries no `id` of its own. `addUnsaved`
//              adds without `changed()`: the store's commit writes it with the item that raised it (end review R3a M2).
//   planLinks  per SOT plan `{ flightId, noted, acked, rerouted, consumed }` (persist-shapes.js planLinkProblem):
//              `get(planId) -> link|null`, `list() -> [{ planId, ...link }]`, `set(planId, link)`, `remove(planId) ->
//              boolean`.
// Every change calls `changed()`, which persists. Answers are copies. A bad argument is a programming error and throws.

const { planLinkProblem } = require('./persist-shapes.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const copy = (x) => structuredClone(x);

/** @param {object[]} initial stored entries @param {{ nextId: (prefix) => string, changed: () => void }} deps */
function createOutbox(initial, { nextId, changed }) {
  let entries = initial.map(copy);
  function addUnsaved(entry) {
    if (!isPlain(entry) || Object.hasOwn(entry, 'id')) throw new Error('outbox.add: an entry is an object without an id');
    const id = nextId('o');
    entries = [...entries, { id, ...copy(entry) }];
    return id;
  }
  return {
    list: () => entries.map(copy),
    add(entry) {
      const id = addUnsaved(entry);
      changed();
      return id;
    },
    addUnsaved,
    remove(id) {
      const kept = entries.filter(e => e.id !== id);
      if (kept.length === entries.length) return false;
      entries = kept;
      changed();
      return true;
    },
    /** The stored list itself (persist, reset). */
    stored: () => entries,
  };
}

/** @param {object} initial `{ [planId]: link }` @param {{ changed: () => void }} deps */
function createPlanLinks(initial, { changed }) {
  let table = copy(initial);
  const planIdOk = (planId) => {
    if (typeof planId !== 'string' || !planId) throw new Error('planLinks: a plan id is a non-empty string');
  };
  return {
    get: (planId) => (Object.hasOwn(table, planId) ? copy(table[planId]) : null),
    list: () => Object.keys(table).sort().map(planId => ({ planId, ...copy(table[planId]) })),
    set(planId, link) {
      planIdOk(planId);
      const p = planLinkProblem(link);
      if (p) throw new Error(`planLinks.set ${planId}: ${p}`);
      table = { ...table, [planId]: copy(link) };
      changed();
    },
    remove(planId) {
      if (!Object.hasOwn(table, planId)) return false;
      const { [planId]: _gone, ...rest } = table;
      table = rest;
      changed();
      return true;
    },
    /** The stored table itself (persist). */
    stored: () => table,
    /** Keep only the links `keep(planId)` answers true for (the mission reset); no `changed()`, the reset persists. */
    keepOnly(keep) {
      table = Object.fromEntries(Object.entries(table).filter(([planId]) => keep(planId)));
    },
  };
}

module.exports = { createOutbox, createPlanLinks };
