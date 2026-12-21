'use strict';

// The DD1801 OPS files from a stereo route (docs/wip/DES-STEREO.md §5): an ordinary plan, the same fields a pilot fills on
// the website, so everything after it (posting to CD, `C` as filed) is today's code. Pure.
//   stereoPlan(record, { callsign, aircraft, atMs, user, wallNow, missionNow })
//     field 7 the callsign; 8 `I` and `M` (a stereo is an IFR military departure); 9 the count, the type's designator and
//     the typed wake category, else the type's own, else none (the SOT's own rule then applies, as for the website);
//     13, 15, 16 the record's aerodromes, route and level; the time is the mission instant `atMs` (null: now) as real
//     Zulu, `depTime` HHMM with `DOF/YYMMDD` so the day is never guessed (plan-time.js realDepartureMs); the filer is the
//     controller's account. The stereo's name is never filed: it is local symbology (the old guide §4A), the plan carries
//     the route it stands for.

const { toRealMs } = require('../../efsp/plan-post/plan-time.js');
const { designatorFor, wakeCategoryForType } = require('../../efsp/aircraft-data.js');

const two = (n) => String(n).padStart(2, '0');

/**
 * @param {{ route: string, departure: string, destination: string, altitude: { unit: string, value: string } }} record
 * @param {{ callsign: string, aircraft: { count: number, type: string, wake: string }, atMs: number|null,
 *   user: { sub: string, name: string }, wallNow: number, missionNow: number }} filing
 * @returns {object} the plan body of a flight-plans.dd1801 `file`
 */
function stereoPlan(record, { callsign, aircraft, atMs, user, wallNow, missionNow }) {
  const real = new Date(toRealMs(atMs ?? missionNow, wallNow, missionNow));
  const type = designatorFor(aircraft.type);
  return {
    aircraftId: callsign, flightRules: 'I', typeOfFlight: 'M',
    numAircraft: aircraft.count, aircraftType: type, wtc: aircraft.wake || wakeCategoryForType(type),
    depAerodrome: record.departure, destAerodrome: record.destination, route: record.route,
    levelUnit: record.altitude.unit, levelValue: record.altitude.value,
    depTime: `${two(real.getUTCHours())}${two(real.getUTCMinutes())}`,
    otherInfo: `DOF/${two(real.getUTCFullYear() % 100)}${two(real.getUTCMonth() + 1)}${two(real.getUTCDate())}`,
    submittedBy: { sub: user.sub, name: user.name },
  };
}

module.exports = { stereoPlan };
