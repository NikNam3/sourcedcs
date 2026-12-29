'use strict';

// What is remembered between two seconds of an aircraft crc-sync flies from a ship (the recovery tanker, the rescue helicopter), and what is noted when it appears or is gone.
// It is known by its DCS group's name alone: after a restart all of this is empty, and the aircraft is found again by the name.
//   BLANK                 a slot of which nothing is known; orders.js writes most of it
//   unitNameOf(slot)      its DCS unit's name (dcs-flown-lua.js)
//   noteArrival({ slot, isThere, isUp, isAboard, wall, dcs })     once a second. It has appeared, or did not in time (NOT_SEEN), or is gone from the deck without our
//                         word (LOST_ON_DECK): then it is made again later. `isAboard`: it has flown and landed
//   createSettling({ trackStore, wallClock, onAnew }) -> (tracks) => boolean     false for some seconds after a start, an empty picture or another link: DCS tells first who is there

const SEC = 1000;
const SETTLE_MS = 20 * SEC;
const APPEAR_MS = 60 * SEC; // later than that it does not

const BLANK = Object.freeze({
  asked: null,      // { at, window }: it is to appear on deck
  tries: 0, notBefore: -Infinity, why: null, // how often it did not, when again, and DCS's reason
  isOpen: false,    // one of its orders has no answer yet
  hasStood: false,  // it has been seen on deck and has not flown since
  startedAt: null, landedAt: null, leftAt: null, removedAt: null, homeAt: null, homing: null, // homing: the tanker's homing.js
  way: null, plan: null, wayAt: -Infinity, retryAt: -Infinity,
  fuel: null, fuelAskedAt: -Infinity, // { lb, at }
});

const unitNameOf = (slot) => `${slot.name}-1`;

function noteArrival({ slot, isThere, isUp, isAboard, wall, dcs }) {
  if (isThere && slot.asked) Object.assign(slot, { why: null, notBefore: -Infinity, removedAt: null });
  if (isUp) slot.tries = 0;
  if (!isThere && slot.hasStood && slot.removedAt === null) dcs.wait(slot, 'LOST_ON_DECK');
  slot.hasStood = isThere && !isUp && !isAboard;
  if (!isThere && slot.asked && !slot.isOpen && wall - slot.asked.at >= APPEAR_MS) dcs.remove(slot, () => dcs.wait(slot, 'NOT_SEEN'));
  if (!isThere) Object.assign(slot, { startedAt: null, landedAt: null, leftAt: null, homeAt: null, homing: null, way: null, fuel: null });
}

function createSettling({ trackStore, wallClock, onAnew }) {
  let settledAt = wallClock.now() + SETTLE_MS;
  let clears = trackStore.clears;
  return (tracks) => {
    const isAnew = trackStore.clears !== clears;
    if (isAnew) onAnew();
    if (isAnew || tracks.length === 0) { clears = trackStore.clears; settledAt = wallClock.now() + SETTLE_MS; }
    return wallClock.now() >= settledAt;
  };
}

module.exports = { BLANK, unitNameOf, noteArrival, createSettling };
