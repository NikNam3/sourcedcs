'use strict';

// The PAR picture this session holds (crc-sync src/par/wire.js, docs/adr/0190): the last `par-picture` frame, when it came,
// and the controller's picks (the approach and the flight the scopes show). A leaf: it imports nothing.
//
// The picks are kept as ids. Which approach and flight are shown is par-model.js's `shownApproach` / `shownFlight`: the pick
// while it is still in the picture, else the approach shown before while it has a flight, and the flight nearest touchdown. A
// pick whose approach left the picture (signed off there) is over: it does not take the scopes when that PAR is worked again.

let _approaches = [];
let _receivedAt = null;
let _approachPick = null;
let _flightPick = null;

/** A frame arrived (`receivedAt` the local wall time, for the plot age between frames). An empty frame clears the picture. */
export function applyParPicture(frame, receivedAt) {
  _approaches = Array.isArray(frame?.approaches) ? frame.approaches : [];
  _receivedAt = _approaches.length ? receivedAt : null;
  if (!_approaches.some(a => a.id === _approachPick)) _approachPick = null;
}

/** @returns {{ approaches: object[], receivedAt: number|null }} */
export function parPicture() { return { approaches: _approaches, receivedAt: _receivedAt }; }

export function pickParApproach(id) { _approachPick = id ?? null; _flightPick = null; }
export function pickParFlight(id) { _flightPick = id ?? null; }
/** @returns {{ approach: string|null, flight: string|null }} the controller's picks as made */
export function parPicks() { return { approach: _approachPick, flight: _flightPick }; }

/** Forgets the picture, not the picks (a reconnect: the next frame says it again, or there is none for this session any more). */
export function clearParPicture() { _approaches = []; _receivedAt = null; }
