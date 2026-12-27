'use strict';

// Places round a ship on a flat sheet, in miles east (`dx`) and north (`dy`) of her. Pure.

const RAD = Math.PI / 180;

export const awayFrom = (at, { lat, lon }) => ({ dx: (lon - at.lon) * 60 * Math.cos(at.lat * RAD), dy: (lat - at.lat) * 60 });
export const placeAt = (at, { dx, dy }) => ({ lat: at.lat + dy / 60, lon: at.lon + dx / 60 / Math.cos(at.lat * RAD) });
export const wayOf = (deg, nm) => ({ dx: nm * Math.sin(deg * RAD), dy: nm * Math.cos(deg * RAD) });
export const milesOf = ({ dx, dy }) => Math.hypot(dx, dy);
/** Bearing of a way, 0 to 360. */
export const bearingOf = ({ dx, dy }) => (Math.atan2(dx, dy) / RAD + 360) % 360;
