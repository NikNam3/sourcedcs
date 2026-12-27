'use strict';

// An aircraft that is to take off, once a second (docs/adr/0221), as arrival.js looks at one that lands: what it is about to do is read from
// its strip and its place, phase.js says the step that follows. Its engines start once it has its clearance (4-3-1) or is told to taxi.

const { nextStep } = require('./phase.js');
const { trackIdOf } = require('./as-track.js');

const UP_FT = 500;       // over the field: from here it flies our points
const ROLLS_KT = 40;     // faster than that nobody stops it any more

/** @param {{ taxiing: object, runway: { aglFtOf(trackId) }, dcs: { order(ac, facts, order), isRefused(id) } }} d taxiing.js, runway-watch.js, dcs-pilot.js */
function createDeparture({ taxiing, runway, dcs }) {
  return {
    /** @returns {{ ac: object, missed: false, isOver: boolean, shortOf: string|null }} `shortOf` a runway end its strip is to say it stands short of */
    look(ac, facts, { isInDcs, dtS }) {
      const same = { ac, missed: false, isOver: false, shortOf: null };
      if (!facts || !isInDcs) return same;
      const { surface, clearance } = facts;
      const isMoving = ac.step.name !== 'COLD';
      if (!isMoving && taxiing.isElsewhere(ac)) return { ...same, isOver: true };
      const taxi = isMoving ? taxiing.look(ac, facts, { goes: ac.step.name === 'TAKING_OFF' }) : null;
      const isAuto = !taxiing.isTowerHuman(ac.ground.field);
      const { step, order } = nextStep(ac.step, {
        mayStart: taxiing.isReady(ac.ground.field) && (['CLEARED', 'RELEASED'].includes(clearance.state) || surface.state !== 'PARKED'),
        takesOff: taxi?.takesOff ?? false,
        isStopped: !isAuto && !['CLEARED_FOR_TAKEOFF', 'AIRBORNE'].includes(surface.state) && ac.groundKt < ROLLS_KT,
        isOnItsWayUp: (runway.aglFtOf(trackIdOf(ac)) ?? 0) > UP_FT,
        isRefused: dcs.isRefused(ac.id),
      }, dtS);
      const isUp = step.name === 'FLYING';
      if (isUp) taxiing.letGo(ac.id);
      if (order) dcs.order(ac, facts, order);
      return { ...same, isOver: taxi?.isStuck ?? false, ac: { ...ac, step, ground: isUp ? null : ac.ground }, shortOf: taxi?.shortOf ?? null };
    },
  };
}

module.exports = { createDeparture };
