'use strict';

// The beacon code allocator follows the world (questions.md Q35; ADR 0175 §7; STATE-MODEL-PLAN-S2 Task 9). After every
// ok item the store reconciles the allocator (src/codes/code-allocator.js) from the world, the one truth: every ACTIVE
// flight's bound code, `clearance.values.code ?? record.beacon` (3-9-3 a 1: the code in the clearance is the one
// assigned), is held by that flight; any other held code is released (an ENDED flight's, a code changed since, an
// undone create's). A shared code (us-special-codes.js isSharedCode: xx00, 1200, 1202, 1255, 1277, 4000) is held by
// nobody, since many aircraft squawk it at once. Two ACTIVE flights binding one code cannot arise (`clear` refuses
// CODE_IN_USE, world-reads.js codeHeldBy); should a file hold it anyway, the lower id keeps it and the store logs the other.
// The allocator's own persistence is Task 14's (efsp-stores.json).

const { isValidCodeFormat } = require('../../codes/code-allocator.js');
const { isSharedCode } = require('../../codes/us-special-codes.js');
const { compareIds } = require('../../flight/requests.js');

/** The code `flight` binds, or null. */
function boundCode(flight) {
  return flight.facts.clearance?.values?.code ?? flight.beacon;
}

/**
 * @param {object} allocator a CodeAllocator
 * @param {object} world
 * @param {number} wallNow wall ms (a released code waits 60 min before it is drawn again)
 * @returns {{ code, flightId, holder }[]} codes two ACTIVE flights bind (the second flight named), for the log
 */
function reconcileCodes(allocator, world, wallNow) {
  const want = new Map();
  const clashes = [];
  const flights = Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').sort((a, b) => compareIds(a.id, b.id));
  for (const fl of flights) {
    const code = boundCode(fl);
    if (!isValidCodeFormat(code) || isSharedCode(code)) continue;
    if (want.has(code)) clashes.push({ code, flightId: fl.id, holder: want.get(code) });
    else want.set(code, fl.id);
  }
  for (const [code] of allocator.snapshot()) if (!want.has(code)) allocator.release(code, wallNow);
  for (const [code, id] of want) if (allocator.holderOf(code) !== id) allocator.reassign(id, code, null);
  return clashes;
}

module.exports = { boundCode, reconcileCodes };
