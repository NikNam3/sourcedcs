'use strict';

// Which return belongs to which track (docs/adr/0213). Pure. Nothing here knows which aircraft a return really is: a track
// takes the return with the code it had, else the nearest one to where it should be, so two targets without a code that cross
// can change places. All tracks are decided together, the surest pair first, each return for one track.

const { haversineM } = require('../../geo');
const { searchM } = require('./predict.js');

/** The code a return and a track share makes the pair sure; a code of another flight rules it out. */
function pairOf(track, contact, settings) {
  const isTarget = contact.id === track.target;
  if (contact.heldBy !== null && contact.heldBy !== track.id && !isTarget) return null;
  if (track.place === null) return isTarget ? { track, contact, sure: true, m: 0 } : null;
  const m = haversineM(track.place.lat, track.place.lon, contact.lat, contact.lon);
  if (!(m <= searchM(track.ageMs, settings))) return null;
  return { track, contact, sure: contact.code !== null && contact.code === track.code, m };
}

/**
 * @param {{ id: string, place: { lat, lon }|null, ageMs: number, code: string|null, target: string|null,
 *   contacts: { id: string, lat: number, lon: number, code: string|null, heldBy: string|null }[] }[]} tracks `place` the
 *   predicted one (null: never seen, only its own target will do), `code` the last one received, `contacts` the returns its
 *   radars have now, `heldBy` the flight whose own code a return squawks
 * @param {{ has(contactId): boolean }} taken returns that belong to a track already
 * @param {object} settings settings.js
 * @returns {Map<string, string>} track id -> contact id
 */
function correlate(tracks, taken, settings) {
  const pairs = tracks.flatMap(t => t.contacts.filter(c => !taken.has(c.id)).map(c => pairOf(t, c, settings)).filter(Boolean));
  pairs.sort((a, b) => Number(b.sure) - Number(a.sure) || a.m - b.m);
  const out = new Map();
  const used = new Set();
  for (const { track, contact } of pairs) {
    if (out.has(track.id) || used.has(contact.id)) continue;
    out.set(track.id, contact.id);
    used.add(contact.id);
  }
  return out;
}

module.exports = { correlate };
