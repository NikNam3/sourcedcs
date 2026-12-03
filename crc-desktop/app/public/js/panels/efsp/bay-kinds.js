'use strict';

// What a Bay is for, read from its descriptor's `view` (crc-sync's bay-kinds.js, DES-ROLES §4.3, slice 6), never from its
// id: a coordination Bay holds the coordination lines. A leaf module: it imports nothing. (The filed-plan view is gone:
// filed plans post themselves as Strips, crc-sync DES-V26 §3.)

/** A coordination Bay (view 'coordination'). */
export function isCoordinationBay(bay) {
  return !!(bay && bay.view === 'coordination');
}

/** Is the Bay `bayId` (one of `bays`, the snapshot's descriptors) a coordination Bay? False for an id `bays` does not name. */
export function isCoordinationBayId(bayId, bays) {
  return isCoordinationBay((bays || []).find(b => b.bayId === bayId));
}
