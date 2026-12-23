'use strict';

// Two optional keys of a facility file, for a Center of several sectors (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md):
//  combinesWith  `{ <pos>: [<pos>, ...] }`: which Positions touch. What one controller holds of them must be connected through this
//                (positions/connected.js). Both sides name each other. Without the key a Facility has no such rule. Written by
//                tools/fir_outlines/ from the areas themselves, never by hand.
//  planPickup    the Position a plan's pickup goes to when its field is under no known airspace; needed where the Facility has
//                several that could take it (checks.js pickupTargets).
// Pure. Every problem is `<key>: <reason>`.

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function listProblem(c, from) {
  const at = `combinesWith.${from}`;
  const list = c.combinesWith[from];
  if (!c.positions.includes(from)) return `combinesWith: names unknown Position ${from}`;
  if (!Array.isArray(list)) return `${at}: must be a list of Positions`;
  if (new Set(list).size !== list.length) return `${at}: names a Position twice`;
  for (const to of list) {
    if (to === from) return `${at}: names itself`;
    if (!c.positions.includes(to)) return `${at}: names unknown Position ${to}`;
    const back = c.combinesWith[to];
    if (!Array.isArray(back) || !back.includes(from)) return `${at}: names ${to}, but combinesWith.${to} does not name ${from}`;
  }
  return null;
}

/** @param {object} c a facility file whose positions are checked @returns {string|null} */
function checkCombines(c) {
  if (c.planPickup !== undefined && !c.positions.includes(c.planPickup)) return `planPickup: names unknown Position ${JSON.stringify(c.planPickup)}`;
  if (c.combinesWith === undefined) return null;
  if (!isPlainObject(c.combinesWith)) return 'combinesWith: must be an object';
  for (const from of Object.keys(c.combinesWith)) {
    const problem = listProblem(c, from);
    if (problem) return problem;
  }
  return null;
}

module.exports = { checkCombines };
