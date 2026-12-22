'use strict';

// The PAR picture this session holds (crc-sync src/par/wire.js, docs/adr/0190): the last `par-picture` frame, when it came,
// and the controller's picks (the approach and the flight the scopes show). A leaf: it imports nothing.
//
// The picks are kept as ids. Which approach and flight are shown is par-model.js's `shownApproach` / `shownFlight`: the pick
// while it is still in the picture, else the frame's first approach (the server's order) and the flight nearest touchdown.

let _approaches = [];
let _receivedAt = null;
let _approachPick = null;
let _flightPick = null;

/** A frame arrived (`receivedAt` the local wall time, for the plot age between frames). An empty frame clears the picture. */
export function applyParPicture(frame, receivedAt) {
  _approaches = Array.isArray(frame?.approaches) ? frame.approaches : [];
  _receivedAt = _approaches.length ? receivedAt : null;
}

/** @returns {{ approaches: object[], receivedAt: number|null }} */
export function parPicture() { return { approaches: _approaches, receivedAt: _receivedAt }; }

export function pickParApproach(id) { _approachPick = id ?? null; _flightPick = null; }
export function pickParFlight(id) { _flightPick = id ?? null; }
/** @returns {{ approach: string|null, flight: string|null }} the controller's picks as made */
export function parPicks() { return { approach: _approachPick, flight: _flightPick }; }

/** Forgets the picture (a reconnect: the next frame says it again). */
export function clearParPicture() { _approaches = []; _receivedAt = null; }
