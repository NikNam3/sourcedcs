'use strict';

// Which windows of the air plan share a leg, and when each really runs (design §5, "The planner"). Pure; minutes from the moment of
// the plan. The windows themselves are the air plan's (flight/ship/windows.js): nothing here changes one, and what the
// planner finds is only an answer.
//   Slot { id, at, len, lands, isOn, isLocked }   `at` when it is wanted, or when it opened (`isOn`)

const { LIMITS, MINUTE_MS } = require('../flight/ship/limits.js');
const { lands, isOver, isRunning, isAhead } = require('../flight/ship/windows.js');
const { SHIP } = require('./tuning.js');

/** The windows still to come or running, in order. */
function slotsOf(windows, now) {
  return windows.filter(w => !isOver(w)).map(w => ({
    id: w.id,
    at: ((w.openedAt ?? w.startAt) - now) / MINUTE_MS,
    len: w.minutes,
    lands: lands(w),
    isOn: isRunning(w),
    isLocked: isAhead(w) && lands(w) && (w.state === 'LOCKED' || w.startAt - now <= LIMITS.lockMin * MINUTE_MS),
  })).sort((a, b) => Number(b.isOn) - Number(a.isOn) || a.at - b.at || Number(a.lands) - Number(b.lands));
}

/** When each runs, none before `first`, before its time or in the gap after the one before it; one that is on has only what is left of it: `[{ slot, from, to }]`. */
function openTimes(slots, first) {
  let free = first;
  return slots.map((slot) => {
    const from = Math.max(slot.at, free);
    const to = slot.isOn ? Math.max(slot.at + slot.len, from + SHIP.heldMin) : from + slot.len;
    free = to + LIMITS.gapMin;
    return { slot, from, to };
  });
}

/** Takes from the front of `queue` the windows that share a leg opening at `first`. */
function takeGroup(queue, first) {
  const group = [queue.shift()];
  while (queue.length && queue[0].at - openTimes(group, first).at(-1).to < SHIP.shareMin) group.push(queue.shift());
  return group;
}

module.exports = { slotsOf, openTimes, takeGroup };
