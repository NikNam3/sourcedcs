'use strict';

// One simulated flight made as a controller would make it: the strip of the Position that has it first, its clearance and its level
// typed through the one way to type (flight-runtime/commands.js), then its aircraft given to the fleet. For whoever wants one: the
// overflights (spawner.js), an arrival. One made for a `field` lands there, and only it accepts an approach (flight/pilot-word.js).

const { wakeCategoryForType } = require('../aircraft/aircraft-data');

/**
 * @param {{ commands: { create, enter, end }, fleet: { add(aircraft) }, hasField(field): boolean, canLand(aircraft): boolean, log: { warn } }} d
 *   `hasField`: whether the directory has the field; `canLand`: whether the type's settings say how it is landed
 */
function createFlightMaker({ commands, fleet, hasField, canLand, log }) {
  /** The strip made and cleared at `pos`; its flight id, or null when something was refused. */
  function stripAt(pos, { callsign, type, military, level }, fixes, destination) {
    const by = { hat: pos, sessionHats: [pos] };
    const refused = (act, out) => {
      log.warn('a traffic flight was refused', { position: pos, callsign, act, refusal: out.refusal.refusal, detail: out.refusal.detail });
      return null;
    };
    const made = commands.create({ ...by, callsign, rules: 'IFR', airborne: true, aircraft: { type, wake: wakeCategoryForType(type) || null, military } });
    if (!made.ok) return refused('create', made);
    for (const text of [`C VIA ${fixes.join(' ')}`, ...(destination === null ? [] : [`C ${destination}`]), `C ${fixes.at(-1)}`, String(level).padStart(3, '0')]) {
      const out = commands.enter({ ...by, subjectId: made.flightId, text });
      if (out.ok) continue;
      commands.end({ ...by, subjectId: made.flightId });
      return refused(text, out);
    }
    return made.flightId;
  }

  /**
   * @param {string} pos the Position whose strip it is
   * @param {object} flight draw-flight.js's: callsign, type, military, level in hundreds of feet, cruiseKt, dcsType, paint, fuelKg
   * @param {{ fixes: string[], start: { lat, lon }, hdg: number, field?: string|null, destination?: string|null }} way `field`: where it is to land, else `destination`: where it says it flies
   * @returns {string|null} its flight id, null when it was refused
   */
  return function makeFlight(pos, flight, { fixes, start, hdg, field = null, destination = null }) {
    if (field !== null && !hasField(field)) {
      log.warn('a traffic flight for a field nobody has', { callsign: flight.callsign, field });
      return null;
    }
    if (field !== null && !canLand(flight)) {
      log.warn('a traffic flight of a type that lands nowhere (`approach` in traffic.json)', { callsign: flight.callsign, dcsType: flight.dcsType });
      return null;
    }
    const flightId = stripAt(pos, flight, fixes, field ?? (hasField(destination) ? null : destination));
    if (flightId === null) return null;
    const { cruiseKt, dcsType, paint, fuelKg } = flight;
    fleet.add({ id: flightId, flightId, field, cruiseKt, lat: start.lat, lon: start.lon, levelFt: flight.level * 100, hdg, kt: cruiseKt, dcsType, paint, fuelKg });
    return flightId;
  };
}

module.exports = { createFlightMaker };
