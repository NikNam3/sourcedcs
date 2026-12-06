'use strict';

// Reads of the subject flight for a transition or a grammar that needs another fact or the track
// (docs/wip/DES-STATE-MODEL.md §5.2; questions.md Q2, Q4 c). ctx.subjectId names the flight (Task 14 sets it), and
// ctx.world holds it. Nothing here guesses: a flight, fact or track the ctx does not have answers null, and the caller
// decides what unknown means (a track-based refusal needs a track, Q4 c).

/** @returns {object|null} the subject flight in ctx.world, or null */
function subjectFlight(ctx) {
  const id = ctx ? ctx.subjectId : undefined;
  if (id === undefined || id === null || !ctx.world || !ctx.world.flights) return null;
  return Object.hasOwn(ctx.world.flights, id) ? ctx.world.flights[id] : null;
}

/** @returns {{ state, values, version }|null} the named fact of the subject flight, or null */
function subjectFact(ctx, name) {
  const flight = subjectFlight(ctx);
  if (!flight || !flight.facts || !Object.hasOwn(flight.facts, name)) return null;
  return flight.facts[name];
}

/** @returns {object|null} the subject flight's track from the lookups, or null (no subject, no track) */
function subjectTrack(ctx) {
  const id = ctx ? ctx.subjectId : undefined;
  if (id === undefined || id === null || !ctx.lookups || typeof ctx.lookups.track !== 'function') return null;
  return ctx.lookups.track(id) || null;
}

module.exports = { subjectFlight, subjectFact, subjectTrack };
