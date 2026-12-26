'use strict';

// What the radars of a Facility have now (docs/adr/0213), read from the one sweep of the server (src/coverage.js): no second
// one. Each Facility has its own computer and its own track (JO 7110.311B 5-4-6 g), so a strip is asked of the radars of the
// Facilities that have the flight, never of all of them.

/**
 * @param {{ illuminated: () => Map<string, Map<string, number>>, facilityRadars: (facilityId) => object[], now: () => number }} deps
 *   `illuminated` track id -> radar id -> its last return (coverage.js); `facilityRadars` every radar a Facility's Positions look through
 * @returns {{ now(): number, of(facilityIds: string[]): { sweepMs: number, radarIds: Set<string>,
 *   contacts: Map<string, { at: number, sweepMs: number, ssr: boolean }> }|null }} null: the Facilities have no radar here
 */
function createRadarReturns({ illuminated, facilityRadars, now }) {
  function of(facilityIds) {
    const radars = new Map(facilityIds.flatMap(f => facilityRadars(f)).filter(r => !r.onGround).map(r => [r.id, r]));
    if (radars.size === 0) return null;
    const contacts = new Map();
    for (const [trackId, byRadar] of illuminated()) {
      for (const [radarId, at] of byRadar) {
        const radar = radars.get(radarId);
        if (!radar) continue;
        const known = contacts.get(String(trackId));
        const ssr = radar.caps?.ssr === true || known?.ssr === true;
        contacts.set(String(trackId), known && known.at >= at ? { ...known, ssr } : { at, sweepMs: radar.sweepMs, ssr });
      }
    }
    return { sweepMs: Math.max(...[...radars.values()].map(r => r.sweepMs)), radarIds: new Set(radars.keys()), contacts };
  }
  return { now, of };
}

/** No radar anywhere: every strip follows its aircraft (tests; a runtime without a radar picture). */
const noRadars = (now) => ({ now, of: () => null });

module.exports = { createRadarReturns, noRadars };
