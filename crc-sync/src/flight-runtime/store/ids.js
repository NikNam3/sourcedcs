'use strict';

// The one id counter of the flight world (STATE-MODEL-PLAN-S2 S4, Task 9): flights `f<n>`, relations `rel<n>`,
// requests `r<n>`, items `h<n>`, outbox entries `o<n>`, all from one counter, persisted (`ids: { next }` in
// flight-world.json) and never reused: an id drawn by an entry the engine refused is not given back (the S2 handoff's
// note), and a mission reset keeps counting (S6), so an id never names two things in the history log or an archive.

const ID_RE = /^([a-z]+)([1-9][0-9]*)$/;

/** @returns {number|null} the counter value of a counter id (`f12` -> 12), or null when `id` is not one */
function numberOf(id) {
  const m = typeof id === 'string' ? ID_RE.exec(id) : null;
  return m ? Number(m[2]) : null;
}

/**
 * @param {number} next the first number to give out (an integer >= 1)
 * @returns {{ next: (prefix: string) => string, peek: () => number }} `next` draws one id, `peek` answers the number the
 *          next draw gives (what is persisted)
 */
function createIds(next) {
  if (!Number.isInteger(next) || next < 1) throw new Error(`ids: next must be an integer >= 1, not ${JSON.stringify(next)}`);
  let n = next;
  return {
    next: (prefix) => `${prefix}${n++}`,
    peek: () => n,
  };
}

module.exports = { createIds, numberOf };
