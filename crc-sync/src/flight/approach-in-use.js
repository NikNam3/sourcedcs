'use strict';

// The approach in use at a field, read from its runways and the published charts: what a pilot asks for (voices/inbound.js), a new
// arrival heads for (traffic/arrivals-spawner.js) and the automatic Center clears for (automation/arrival-duties.js). Pure.

const { endsInUse } = require('./world-reads.js');

/** Which one, the first that is published: one with a glideslope before one without. */
const TYPES = Object.freeze(['ILS', 'TAC', 'LOC']);

/**
 * @param {{ world: object, lookups: { procedure(type, end) }, ends: string[], refusedEnds: string[] }} q `ends` the field's runway ends,
 *   `refusedEnds` those DCS lands nobody on now (traffic/landing-ends.js)
 * @returns {{ type: string, runwayEnd: string }|null} to the one runway end arrivals use, or the one left when that is refused; null while it
 *   is not one or nothing is published for it
 */
function approachInUse({ world, lookups, ends, refusedEnds }) {
  const open = ends.filter(end => !refusedEnds.includes(end));
  const inUse = endsInUse(world, ends).filter(e => e.use !== 'DEPARTURES' && open.includes(e.end)).map(e => e.end);
  const left = inUse.length || open.length === ends.length ? inUse : open;
  if (left.length !== 1) return null;
  const type = TYPES.find(t => lookups.procedure(t, left[0]) !== null);
  return type ? { type, runwayEnd: left[0] } : null;
}

module.exports = { approachInUse };
