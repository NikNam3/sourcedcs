'use strict';

// The airspace definitions (docs/wip/DES-AIRSPACE.md §4, §5.1, §6.1): follows the SOT's airspaces.all and keeps its last answer
// by theater. crc-sync only reads it (H300). Two things the SOT cannot know are settled here, each logged on every answer:
// a Position no facility file has is left out of its area, never guessed; a code that is a word of the commands could not be
// typed, so that area is left out.

const { followCollection } = require('../sim/collection-follower');
const { claimsOf } = require('../flight/grammar/index.js');

/** The words behind an area's code (words.js). */
const AREA_WORDS = Object.freeze(['HOT', 'COLD']);

const isWord = (code) => AREA_WORDS.includes(code) || claimsOf(code).length > 0 || claimsOf(code, 'place').length > 0;

/**
 * @param {{ directory: { isPosition(id): boolean }, log: { warn }, onAnswer: (known: object) => void }} d
 * @returns {{ start(sot), stop(), known(): object|null, of(theater: string): Map<string, Area>, count(): number }} `count()` moves with every
 *   answer read
 */
function createDefinitions({ directory, log, onAnswer }) {
  const none = new Map();
  let follower = null;
  let byTheater = new Map();
  let answers = 0;

  function usable(area) {
    if (!isWord(area.airspaceId)) return true;
    log.warn('an airspace code is a word of the commands, the airspace is left out', { theater: area.theater, airspaceId: area.airspaceId });
    return false;
  }

  /** The record with only the Positions there are. */
  function staffable(area) {
    const known = (positionId) => {
      if (directory.isPosition(positionId)) return true;
      log.warn('an airspace names a Position no facility file has', { theater: area.theater, airspaceId: area.airspaceId, positionId });
      return false;
    };
    const one = (id) => (id && known(id) ? id : null);
    return { ...area, controllingPositionId: one(area.controllingPositionId),
      ...(Object.hasOwn(area, 'usingPositionId') ? { usingPositionId: one(area.usingPositionId) } : {}),
      ...(area.ownerPositionIds ? { ownerPositionIds: area.ownerPositionIds.filter(known) } : {}) };
  }

  function read(known) {
    byTheater = new Map();
    answers += 1;
    for (const { record } of known.state === 'OK' ? known.value : []) {
      if (!usable(record)) continue;
      const area = staffable(record);
      if (!byTheater.has(area.theater)) byTheater.set(area.theater, new Map());
      byTheater.get(area.theater).set(area.airspaceId, area);
    }
    onAnswer(known);
  }

  return {
    start(sot) { follower = followCollection({ sot, domain: 'airspaces', item: 'all', onAnswer: read }); },
    stop() { follower?.stop(); follower = null; },
    known: () => follower?.last() ?? null,
    of: (theater) => byTheater.get(theater) ?? none,
    count: () => answers,
  };
}

module.exports = { createDefinitions, AREA_WORDS };
