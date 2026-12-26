'use strict';

// What the strip and the filed plan say of a flight's way beyond the cleared route, for who walks it (ahead-view.js, lists/): the filed fixes while
// nothing was cleared, and where it lands. Pure.

/** The filed route's words, its airports left out, while the strip names no fix; else []. */
function filedFixes(facts, plan) {
  if (facts.lateral.values.route?.length || facts.lateral.values.fix) return [];
  const ends = [plan?.departure, plan?.destination];
  return (plan?.route ?? '').split(/\s+/).filter(w => w && !ends.includes(w));
}

/** The airport it is bound for: the clearance's limit, else its destination, else the plan's: the first the mission has. */
function boundFor(facts, plan, airports) {
  const { limit, destination } = facts.clearance?.values ?? {};
  return [limit, destination, plan?.destination].find(x => typeof x === 'string' && airports.has(x)) ?? null;
}

/**
 * @param {object} facts @param {object|null} plan plan-link.js filedOf's @param {{ airports: Map }|null} index the point index
 * @param {(end: string) => { threshold: { lat, lon } }|null} endGeometry
 * @returns {{ field: string, at: { lat, lon } }|null} the runway end it was cleared to, else the airport; null when it is bound for none we know
 */
function landingPlace(facts, plan, index, endGeometry) {
  const field = index?.airports ? boundFor(facts, plan, index.airports) : null;
  if (field === null) return null;
  const end = facts.lateral.values.approach?.runwayEnd ?? null;
  const threshold = end !== null && end.startsWith(`${field}/`) ? endGeometry(end)?.threshold : null;
  return { field, at: threshold ?? index.airports.get(field) };
}

module.exports = { filedFixes, boundFor, landingPlace };
