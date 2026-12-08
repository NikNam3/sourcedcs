'use strict';

// The release revert (H189, H190; docs/wip/DES-STATE-MODEL.md §6.2; STATE-MODEL-PLAN-S2 Task 9, P5; questions.md Q33):
// a runway end whose release switch is REQUIRED while its release owner (Lookups.releaseOwner, the receiver of
// departures, H202) is not staffed (Lookups.staffed: signed on, or covered by a consolidation) goes back to AUTO, so the
// tower is never left waiting for a release nobody can give (7110.65 4-3-4: the release is the owner's; H189). Not
// before the start-up grace has passed (H190: the last process's controllers are still reconnecting): wall time
// `startedWall + signOnGraceMs`. Each end goes AUTO through the place fact's world `revert` kind
// (facts/place/release-switch.js), one world item per end, so its effects (questions.md Q3's twin row: the flights held
// for that release are released standing) run in the same item.
// The store calls this after every staffing change and Task 10's 1 Hz tick calls it too (Q33): it is idempotent and
// cheap, a scan of the runway ends, and answers no input when no REQUIRED end lacks its owner. A revert the engine
// refuses is warned once per end and refusal code (createRevertWarnings; mid-review R2 M9), not on every tick: the mark
// clears when the revert passes or the end leaves REQUIRED.

/** @returns {boolean} whether the H190 grace is over at wall time `wallNow` */
const graceOver = (wallNow, startedWall, signOnGraceMs) => wallNow >= startedWall + signOnGraceMs;

/**
 * The world inputs that revert every REQUIRED end whose release owner is not staffed, ends in id order.
 * @param {object} world
 * @param {object} lookups the Lookups of `world` (releaseOwner, staffed)
 * @returns {object[]} Inputs `{ source: 'world', subjectId: end, fact: 'releaseSwitch', kind: 'revert', args: {} }`
 */
function revertInputs(world, lookups) {
  return Object.values(world.places)
    .filter(p => p.placeKind === 'runwayEnd' && p.facts.releaseSwitch?.state === 'REQUIRED')
    .filter(p => {
      const owner = lookups.releaseOwner(p.id);
      return owner === null || lookups.staffed(owner) !== true;
    })
    .map(p => p.id)
    .sort()
    .map(end => ({ source: 'world', subjectId: end, fact: 'releaseSwitch', kind: 'revert', args: {} }));
}

/** @returns {string[]} the REQUIRED ends, in id order (the cheap first test, before the Lookups are built) */
const requiredEnds = (world) => Object.values(world.places)
  .filter(p => p.facts.releaseSwitch?.state === 'REQUIRED').map(p => p.id).sort();

/**
 * Which refused reverts were warned already (see the head).
 * @returns {{ first(end, code): boolean, passed(end): void, keepOnly(ends: string[]): void }} `first` answers true (and
 *          marks it) the first time `end` is refused with `code`
 */
function createRevertWarnings() {
  const warned = new Map();
  return {
    first(end, code) {
      if (warned.get(end) === code) return false;
      warned.set(end, code);
      return true;
    },
    passed: (end) => { warned.delete(end); },
    keepOnly(ends) {
      const keep = new Set(ends);
      for (const end of [...warned.keys()]) if (!keep.has(end)) warned.delete(end);
    },
  };
}

module.exports = { graceOver, revertInputs, requiredEnds, createRevertWarnings };
