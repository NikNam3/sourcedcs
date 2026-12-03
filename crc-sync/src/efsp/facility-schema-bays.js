'use strict';

// The Bay view rules of a facility file (docs/adr/0093, DES-ROLES §4.3): which views exist and how many of each a
// Position may have. facility-schema.js calls `validateBayViews` among its Bay descriptor checks.

const { FILED_PLANS_VIEW, COMPONENT_VIEWS } = require('./bay-kinds');

// 'pattern' (PriFly's leg board) removed: live test U19, docs/adr/0137.
const BAY_VIEWS = Object.freeze([...COMPONENT_VIEWS, FILED_PLANS_VIEW]);
// A view a Position has at most one Bay of.
const ONE_PER_POSITION = Object.freeze([FILED_PLANS_VIEW]);

/** A problem string for an unknown view, or a view a Position has twice that it may have once; else null. */
function validateBayViews(candidate) {
  for (const [positionId, bays] of Object.entries(candidate.bays || {})) {
    for (const bay of bays) {
      if (bay.view !== undefined && !BAY_VIEWS.includes(bay.view)) {
        return `bays.${positionId}.${bay.bayId}: unknown view ${JSON.stringify(bay.view)} (one of ${BAY_VIEWS.join(', ')})`;
      }
    }
    for (const view of ONE_PER_POSITION) {
      const n = bays.filter(b => b.view === view).length;
      if (n > 1) return `bays.${positionId}: at most one Bay has view '${view}', found ${n}`;
    }
  }
  return null;
}

module.exports = { BAY_VIEWS, validateBayViews };
