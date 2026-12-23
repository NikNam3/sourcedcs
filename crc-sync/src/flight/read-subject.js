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

/** @returns {{ lo, hi }|null} the altitude or block in `values` of the vertical fact, hundreds of feet, one altitude being both */
function assignedLevel({ alt = null, lo = null, hi = null } = {}) {
  if (lo !== null) return { lo, hi };
  return alt === null ? null : { lo: alt, hi: alt };
}

/** @returns {number|null} the altitude in feet a flight at `altFt` climbs or descends to: the near edge of a block, null inside it */
function clearedFtFrom(altFt, vertical) {
  const level = assignedLevel(vertical?.values);
  if (level === null || !Number.isFinite(altFt)) return null;
  const [lo, hi] = [level.lo * 100, level.hi * 100];
  return altFt < lo ? lo : altFt > hi ? hi : null;
}

/** @returns {{ lo, hi }|null} the altitude the subject has: assigned (in `vertical`, its own when left out), else flown */
function subjectLevel(ctx, vertical = subjectFact(ctx, 'vertical')) {
  const ft = subjectTrack(ctx)?.altFt;
  return assignedLevel(vertical?.values) ?? (Number.isFinite(ft) ? { lo: ft / 100, hi: ft / 100 } : null);
}

module.exports = { subjectFlight, subjectFact, subjectTrack, assignedLevel, clearedFtFrom, subjectLevel };
