'use strict';

// What a Bay is for, read from its descriptor's `view` (crc-sync's bay-kinds.js, DES-ROLES §4.3, slice 6), never from its
// id: a filed-plan Bay shows the filed flight plans, not Strips; a coordination Bay holds the coordination lines. A leaf
// module: it imports nothing.

/** The filed-plan queue (view 'filed-plans'): its content is the filed DD1801 plans, not a Rack of Strips. */
export function isFiledPlansBay(bay) {
  return !!(bay && bay.view === 'filed-plans');
}

/** A coordination Bay (view 'coordination'). */
export function isCoordinationBay(bay) {
  return !!(bay && bay.view === 'coordination');
}

/** The ids of the filed-plan Bays among `bays` (a Strip there is shown nowhere, so it counts nowhere). */
export function filedPlansBayIds(bays) {
  return new Set((bays || []).filter(isFiledPlansBay).map(b => b.bayId));
}

/** Is the Bay `bayId` (one of `bays`, the snapshot's descriptors) a coordination Bay? False for an id `bays` does not name. */
export function isCoordinationBayId(bayId, bays) {
  return isCoordinationBay((bays || []).find(b => b.bayId === bayId));
}
