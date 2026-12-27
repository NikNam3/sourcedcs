'use strict';

// The ships this session is shown, as they are this second: the last `ship-picture` frame (crc-sync src/flight-runtime/ships/picture.js,
// docs/adr/0226). What stands on the records (windows, Case, her aircraft) is in the flight store. A leaf: it imports nothing.

let _pictures = new Map(); // ship id -> her picture

/** A frame replaces all; an empty one says that this session has no ship any more. */
export function applyShipPicture(frame) {
  _pictures = new Map((Array.isArray(frame?.ships) ? frame.ships : []).map(s => [s.id, s]));
}

export const shipPicture = (id) => _pictures.get(id) ?? null;
/** All of them. */
export const shipPictures = () => [..._pictures.values()];
export function clearShipPictures() { _pictures = new Map(); }
