'use strict';

// The ATIS letter (V26-PLAN-4A step 6, ADR 0187; 7110.65 2-9-1 b, 2-9-2 b). Pure.
//   - the letters go A to Z in order and on again "without regard to the beginning of a new day" (2-9-1 b);
//   - a new broadcast, so the next letter, whenever what it says changes: a new official observation "regardless of
//     whether there is or is not a change in values", a runway or approach change, a new or cancelled NOTAM (2-9-2 b).
//     The caller folds all of it into one `key`; same key, same letter;
//   - "the first resumed broadcast message" after "a broadcast interruption of more than 12 hours" is A (2-9-1 b).
//     Interruption is wall time: a real outage, not mission time.
// observationSlot: the routine observation a mission time falls in, every `minutes` from midnight Zulu; a new slot is a
// new official observation (DCS weather does not change within a mission, so there are no special observations).

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const RESTART_AFTER_MS = 12 * 3600_000;

/**
 * @param {{ prev: { letter: string, key: string, offAirAt: number|null }|null, key: string, nowWall: number }} i
 * @returns {string} the letter of the broadcast with content `key` at wall time `nowWall`
 */
function letterFor({ prev, key, nowWall }) {
  if (!prev || !prev.letter) return LETTERS[0];
  if (prev.offAirAt !== null && nowWall - prev.offAirAt > RESTART_AFTER_MS) return LETTERS[0];
  if (prev.key === key) return prev.letter;
  return LETTERS[(LETTERS.indexOf(prev.letter) + 1) % LETTERS.length];
}

/** @returns {number} the start (mission ms) of the `minutes` observation slot `zuluMs` falls in */
function observationSlot(zuluMs, minutes) {
  const step = minutes * 60_000;
  return Math.floor(zuluMs / step) * step;
}

module.exports = { letterFor, observationSlot, LETTERS };
