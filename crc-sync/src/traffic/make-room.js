'use strict';

// Room for an aircraft that finds no parking place because the mission has static aircraft standing in the way (docs/adr/0221): of the places it could
// have without them, the one with the fewest in the way, then the shortest way; those few are taken away in DCS, and it finds the place when it asks again.
//   - only static aircraft, never another object, and none a player is near enough to see go
//   - looked for every AGAIN_MS at most: it works out a way to every place

const { openSpots, isTaken } = require('../ground/spots.js');

const AGAIN_MS = 15_000;

/** @param {{ parking: { takeAway(field, names): boolean }, isSeen: (place: { lat, lon }) => boolean, wallClock: { now() } }} d parking-check.js */
function createRoomMaker({ parking, isSeen, wallClock }) {
  const askedAt = new Map(); // field -> when

  return {
    /**
     * @param {string} field @param {object} net network.js's @param {{ lengthM, spanM }|null} size
     * @param {{ places: object[], things: object[], parked: { x, y, lat, lon, spanM, name }[], kept: number[], metersTo: (spot) => number|null,
     *   touchedTo: (spot) => object[] }} q `parked` the static aircraft, in nobody's way for `metersTo`; `touchedTo` those of them it would touch on its way
     */
    makeRoom(field, net, size, { places, things, parked, kept, metersTo, touchedTo }) {
      if (wallClock.now() - (askedAt.get(field) ?? -Infinity) < AGAIN_MS) return;
      askedAt.set(field, wallClock.now());
      const choices = [];
      for (const spot of openSpots(net, size, { places, things, kept })) {
        const meters = metersTo(spot);
        if (meters === null) continue;
        const inTheWay = [...new Set([...parked.filter(p => isTaken(spot, [p], size)), ...touchedTo(spot)])];
        if (inTheWay.length && inTheWay.every(p => p.name !== null && !isSeen(p))) choices.push({ inTheWay, meters });
      }
      choices.sort((a, b) => a.inTheWay.length - b.inTheWay.length || a.meters - b.meters);
      if (choices.length) parking.takeAway(field, choices[0].inTheWay.map(p => p.name));
    },
    missionLoaded() { askedAt.clear(); },
  };
}

module.exports = { createRoomMaker };
