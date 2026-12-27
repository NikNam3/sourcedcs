'use strict';

// The DD1801 of a simulated departure (docs/adr/0221): an ordinary plan sent to the SOT, as OPS files a stereo route
// (flight-runtime/plans/file-stereo.js), so it posts at Clearance Delivery like a player's. FILER is how its strip is known as one of ours. Pure.

const { wakeCategoryForType } = require('../aircraft/aircraft-data');

const FILER = Object.freeze({ sub: 'traffic', name: 'TRAFFIC' });
const two = (n) => String(n).padStart(2, '0');

/**
 * @param {{ callsign, type, military: boolean, level: number }} flight draw-flight.js's, `level` in hundreds of feet
 * @param {{ from: string, to: string, fixes: string[], atMs: number }} way ICAO codes, and when it wants to leave, real time
 */
function trafficPlan({ callsign, type, military, level }, { from, to, fixes, atMs }) {
  const at = new Date(atMs);
  return {
    aircraftId: callsign, flightRules: 'I', typeOfFlight: military ? 'M' : 'S', numAircraft: 1, aircraftType: type, wtc: wakeCategoryForType(type) || 'M',
    depAerodrome: from, destAerodrome: to, route: fixes.join(' '), levelUnit: 'F', levelValue: String(level).padStart(3, '0'),
    depTime: `${two(at.getUTCHours())}${two(at.getUTCMinutes())}`,
    otherInfo: `DOF/${two(at.getUTCFullYear() % 100)}${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}`,
    submittedBy: { ...FILER },
  };
}

module.exports = { trafficPlan, FILER };
