'use strict';

// Airspace in crc-sync (docs/wip/DES-AIRSPACE.md §5.1), put together for createApp. The followers start with the SOT client
// (app/sot-collections.js); the reader exists from the start and knows nothing until the first answer.

const { createDefinitions } = require('./definitions.js');
const { createBookings } = require('./bookings.js');
const { createAreas } = require('./areas.js');
const { createShipAreas } = require('./ship-areas.js');

/** What an answer says, without when it was read. */
const said = (known) => JSON.stringify([known.state, known.old === true, known.value ?? known.reason]);

/**
 * @param {object} d
 * @param {object} d.directory the facility directory
 * @param {() => string|null} d.theater the loaded mission's
 * @param {{ now(): number }} d.wallClock bookings are real time
 * @param {(lat: number, lon: number) => number|null} d.groundFt the ground's height, null where it is not known
 * @param {(ship: string) => { lat, lon }|null} [d.shipPosition] where a ship is; null while nobody measures it
 * @param {(positionId: string) => boolean} [d.staffed] whether somebody works the Position, there or by covering it
 * @param {{ warn }} d.log
 * @returns {{ areas: object, start(sot: object|null), stop(), refreshBookings(): Promise<void> }} `areas` is areas.js's reader with `onChange(fn)`,
 *   which runs after every answer that says something new
 */
function createAirspace({ directory, theater, wallClock, groundFt, shipPosition = () => null, staffed = () => false, log }) {
  const listeners = [];
  const heard = (item) => {
    let last = null;
    return (known) => {
      const now = said(known);
      if (now === last) return;
      last = now;
      for (const fn of listeners) fn(item);
    };
  };
  const definitions = createDefinitions({ directory, log, onAnswer: heard('definitions') });
  const bookings = createBookings({ onAnswer: heard('bookings') });
  const shipAreas = createShipAreas({ directory, shipPosition, staffed });
  const areas = { ...createAreas({ definitions, bookings, theater, now: () => wallClock.now(), groundFt, shipAreas }), onChange: (fn) => { listeners.push(fn); } };
  const stop = () => { definitions.stop(); bookings.stop(); };
  return {
    areas,
    start(sot) { stop(); definitions.start(sot); bookings.start(sot); },
    stop,
    refreshBookings: () => bookings.refresh(),
  };
}

module.exports = { createAirspace };
