'use strict';

// The mission reset of the flight store (STATE-MODEL-PLAN-S2 S6, Task 9; Review Focus 5; questions.md Q39; end review
// R3a C1), in this order:
//   1. every ACTIVE ship aircraft, then every ACTIVE flight ends MISSION_RESET, one world item each in id order (engine/end.js: its open plan closes and
//      the store queues the status in the outbox, which the reset keeps); a refused end is warned and the reset goes on
//   2. the world persisted, so the ended session's ids are on disk before its history leaves (archive.js)
//   3. the session closed (archive.js: its archive with the retired records, its history and ended files moved beside
//      it, mid-review R2 M10) and the retirement clocks cleared
//   4. the plan links cleared but those an unsent outbox entry names (Q39)
//   5. the store's `startEmpty(missionId)`: a world of initial places, no items, floors or views, the mission id,
//      persisted, one sync epoch
// The store owns its state; this module only orders the steps over the store's hooks.

const { compareIds } = require('../../flight/requests.js');
const { recordOf } = require('../../flight/engine/world.js');
const { closeSession } = require('./archive.js');

const { allOf } = require('../../flight/ship-aircraft/reads.js');

const activeIds = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').map(f => f.id).sort(compareIds);

function endSession({ world, apply, log }) {
  const aircraft = allOf(world()).filter(a => a.life.state === 'ACTIVE').map(a => a.id).sort(compareIds);
  for (const subjectId of [...aircraft, ...activeIds(world())]) {
    if (recordOf(world(), subjectId).life.state !== 'ACTIVE') continue;   // an earlier end's relation step ended it
    const out = apply({ source: 'world', end: { subjectId, reason: 'MISSION_RESET' } });
    if (!out.ok) log.warn('mission reset: record not ended', { subjectId, refusal: out.refusal.refusal, detail: out.refusal.detail });
  }
}

/**
 * @param {string|null} missionId the new session's
 * @param {{ world: () => object, missionId: () => string|null, apply, persist: () => boolean, archiveDir: string,
 *           history, ended, retirement, outbox: { stored }, planLinks: { keepOnly }, log: { warn, error },
 *           startEmpty: (missionId) => void }} h the store's hooks
 * @returns {string|null} the archive file written (archive.js closeSession)
 */
function resetSession(missionId, h) {
  if (missionId !== null && !(typeof missionId === 'string' && missionId)) throw new Error('resetForMission: a mission id is text or null');
  endSession(h);
  const saved = h.persist();
  const archive = closeSession({ dir: h.archiveDir, missionId: h.missionId(), world: h.world(), history: h.history,
    ended: h.ended, rotate: saved, log: h.log });
  h.retirement.clear();
  const pending = new Set(h.outbox.stored().map(e => e.planId).filter(id => typeof id === 'string'));
  h.planLinks.keepOnly(planId => pending.has(planId));
  h.startEmpty(missionId);
  return archive;
}

module.exports = { resetSession, activeIds };
