'use strict';

// The ROUTE block of the lateral fact (docs/wip/DES-STATE-MODEL.md §5.2 lateral, H195; STATE-MODEL-PLAN-S1 Task 3):
// the cleared route as a list of fixes and airways. Pure; nothing here touches its input.

const { refuse } = require('../refusal.js');

/** An airway name (`UA1`, `G8`, `UL333`): passes a route without a fix lookup (Task 3 brief). */
const AIRWAY_RE = /^[A-Z]{1,2}\d{1,3}$/;

/**
 * The route from `fix` on (4-4-6: DCT to a fix on the route trims it to start there), or null when `fix` is not on it.
 * A fix on the route twice trims to its first place (the next time the flight reaches it).
 * @param {string[]} route
 * @param {string} fix
 * @returns {string[]|null} a new list
 */
function trimTo(route, fix) {
  const i = route.indexOf(fix);
  return i < 0 ? null : route.slice(i);
}

/**
 * Why `route` is not a cleared route: BAD_ARGS (not a non-empty list of names), UNKNOWN_FIX naming the first element
 * that is neither a fix the lookups know nor an airway name; or null.
 */
function routeRefusal(route, lookups) {
  if (!Array.isArray(route) || route.length === 0) return refuse('BAD_ARGS', { detail: 'route is a non-empty list of fixes and airways' });
  for (const name of route) {
    if (typeof name !== 'string' || !name) return refuse('BAD_ARGS', { detail: 'route names a non-string' });
    if (!AIRWAY_RE.test(name) && !lookups.isFix(name)) return refuse('UNKNOWN_FIX', { detail: name });
  }
  return null;
}

module.exports = { AIRWAY_RE, trimTo, routeRefusal };
