'use strict';

// A ship's picture on the wire (docs/adr/0226): one server-to-client frame, `ship-picture`, once a second to each session with a hat at
// a ship, sent as the PAR picture is (src/par/wire.js): measured, no seq, nothing to resync.
//   { version: 1, type: 'ship-picture', at, ships: [ picture.js's ] }    at: mission time
// A session gets the ships of its hats' Facilities, the ones the flight wire shows it (wire/ship-view.js). The Position
// whose airspace her own area lies in gets her without her jets and her deck: where she is, her plan, her stack. One that had a ship and has
// none now gets one empty frame.

const { shipsOf, shipsAround } = require('../wire/ship-view.js');

const VERSION = 1;
const PICTURE = 'ship-picture';
const FRAME_TYPES = Object.freeze([PICTURE]);

/** Her picture for those who are not aboard. */
const fromOutside = (picture) => ({ ...picture, jets: [], cameBack: [], late: {}, rejoin: {}, gaps: [], proposed: { approachAt: {}, angels: {}, approach: {}, level: {}, next: {} }, canLaunch: [], deck: null });

const pictureFrame = (at, ships) => ({ version: VERSION, type: PICTURE, at, ships });

/**
 * @param {{ pictureOf: (ship) => object, hatsOf: (session) => string[], directory: object, ownersOf: (airspaceId) => string[], clock: { now() } }} d
 * @returns {{ frameFor(session): object|null }}
 */
function createShipPictureWire({ pictureOf, hatsOf, directory, ownersOf, clock }) {
  const had = new WeakSet();
  return {
    frameFor(session) {
      const hats = hatsOf(session), ships = [...shipsOf(hats, directory).map(pictureOf), ...shipsAround(hats, directory, ownersOf).map(ship => fromOutside(pictureOf(ship)))];
      if (ships.length === 0 && !had.has(session)) return null;
      if (ships.length > 0) had.add(session); else had.delete(session);
      return pictureFrame(clock.now(), ships);
    },
  };
}

module.exports = { createShipPictureWire, pictureFrame, FRAME_TYPES };
