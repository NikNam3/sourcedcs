'use strict';

// The stereo routes OPS may file (crc-sync docs/wip/DES-STEREO.md §5): the snapshot's `stereoRoutes` and each
// `efsp-stereo-delta`, the whole list each time, `{ name, route, departure, destination, altitude }` in name order. Empty
// when crc-sync has no answer from the SOT. A leaf: it imports nothing.

let _routes = [];

const copy = (r) => ({ ...r, altitude: { ...(r.altitude || {}) } });

/** The list received; anything not a list (a snapshot from an older crc-sync) is none. */
export function setStereoRoutes(list) {
  _routes = Array.isArray(list) ? list.filter(r => r && typeof r.name === 'string').map(copy) : [];
}

export function stereoRoutes() { return _routes.map(copy); }
