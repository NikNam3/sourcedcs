'use strict';

// The Bay rules of a facility file (docs/adr/0093, DES-ROLES §4.3): which views exist, how many of each a Position may
// have, and the Bay id suffixes the client keeps for itself. facility-schema.js calls these among its Bay descriptor checks.

const { COORDINATION_VIEW, COMPONENT_VIEWS } = require('./bay-kinds');

// 'pattern' (PriFly's leg board) removed: live test U19, docs/adr/0137.
const BAY_VIEWS = Object.freeze([...COMPONENT_VIEWS, COORDINATION_VIEW]);
// A view a Position has at most one Bay of.
const ONE_PER_POSITION = Object.freeze([COORDINATION_VIEW]);
// Views that were removed, each with why, so a file (a state/ copy above all) that still has one is told what to do.
const REMOVED_VIEWS = Object.freeze({
  'filed-plans': 'filed plans post themselves as Strips (DES-V26 §3): delete the Bay',
});

/** A problem string for an unknown view, or a view a Position has twice that it may have once; else null. */
function validateBayViews(candidate) {
  for (const [positionId, bays] of Object.entries(candidate.bays || {})) {
    for (const bay of bays) {
      if (Object.hasOwn(REMOVED_VIEWS, bay.view)) {
        return `bays.${positionId}.${bay.bayId}: view ${JSON.stringify(bay.view)} is removed: ${REMOVED_VIEWS[bay.view]}`;
      }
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

// The client's own pseudo-Bays end so (crc-desktop panels/efsp/efsp-state.js: the search Bay, the "WITH" Bay): a file
// Bay with such an id would be taken for one.
const RESERVED_BAY_SUFFIXES = Object.freeze(['-search', '-with']);

/** A problem string for a Bay id ending in a client pseudo-Bay's suffix, else null. */
function validateBayIds(candidate) {
  for (const [positionId, bays] of Object.entries(candidate.bays || {})) {
    for (const bay of bays) {
      const suffix = typeof bay.bayId === 'string' ? RESERVED_BAY_SUFFIXES.find(x => bay.bayId.endsWith(x)) : null;
      if (suffix) return `bays.${positionId}.${bay.bayId}: a Bay id may not end ${suffix} (the client's pseudo-Bays do)`;
    }
  }
  return null;
}

module.exports = { BAY_VIEWS, REMOVED_VIEWS, RESERVED_BAY_SUFFIXES, validateBayViews, validateBayIds };
