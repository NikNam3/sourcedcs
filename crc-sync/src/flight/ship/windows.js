'use strict';

// The arithmetic of a ship's windows (state page machine W). Pure. A window is
//   { id: 'W<n>', kind: 'LAUNCH'|'RECOVERY'|'BOTH', event: number|null, startAt, minutes, openedAt: number|null, state }
// times in mission ms; `event` ties a recovery to its launch. It is over its `minutes` after it really opened.
//
// place(windows, w, now, { pushesLocked }) puts `w` among the others, the list sorted by start:
//   - a start in the past is now; at least gapMin lie between two windows
//   - `w` goes behind one that starts before or with it, and pushes the planned ones after it back, one after the other
//   - a recovery starts after the launch of its event is over, whichever of the two was entered last
//   - a window OPEN or CLOSING stands where it is, and so does a LOCKED one: others go round it. Only what really happens
//     (`pushesLocked`: a window that opens late) moves a LOCKED one
//   - null: `w` itself stands (open, or locked with the start it had) and reaches into one that stands too
// Windows that are over are in nobody's way and stay in the list.

const { LIMITS, MINUTE_MS } = require('./limits.js');

const KINDS = Object.freeze(['LAUNCH', 'RECOVERY', 'BOTH']);
const WINDOW_STATES = Object.freeze(['PLANNED', 'LOCKED', 'OPEN', 'CLOSING', 'DONE', 'CANCELLED']);
const GAP_MS = LIMITS.gapMin * MINUTE_MS;

const lands = (w) => w.kind !== 'LAUNCH';
const launches = (w) => w.kind !== 'RECOVERY';
const isAhead = (w) => w.state === 'PLANNED' || w.state === 'LOCKED';
const isRunning = (w) => w.state === 'OPEN' || w.state === 'CLOSING';
const isOver = (w) => !isAhead(w) && !isRunning(w);
const beginOf = (w) => w.openedAt ?? w.startAt;
const endOf = (w) => beginOf(w) + w.minutes * MINUTE_MS;

const byStart = (a, b) => a.startAt - b.startAt || Number(a.id.slice(1)) - Number(b.id.slice(1));
const touches = (a, b) => beginOf(a) < endOf(b) + GAP_MS && beginOf(b) < endOf(a) + GAP_MS;
const isLaunchOf = (w, recovery) => w.kind === 'LAUNCH' && w.event !== null && w.event === recovery.event && recovery.kind === 'RECOVERY';

/** `w` at its start or the first free place after it among `placed`. */
function settle(w, placed) {
  const launch = placed.find(p => isLaunchOf(p, w));
  let startAt = launch ? Math.max(w.startAt, endOf(launch) + GAP_MS) : w.startAt;
  for (const p of [...placed].sort(byStart)) if (touches({ ...w, startAt }, p)) startAt = endOf(p) + GAP_MS;
  return startAt === w.startAt ? w : { ...w, startAt };
}

function place(windows, w, now, { pushesLocked = false } = {}) {
  const over = windows.filter(o => o.id !== w.id && isOver(o));
  const others = windows.filter(o => o.id !== w.id && !isOver(o));
  const before = windows.find(o => o.id === w.id);
  const stands = (o) => isRunning(o) || (o.state === 'LOCKED' && !pushesLocked);
  const placed = others.filter(stands);
  const movable = others.filter(o => !stands(o)).sort(byStart);

  if (isRunning(w) || (w.state === 'LOCKED' && before?.startAt === w.startAt)) {
    if (placed.some(p => touches(w, p))) return null;
    placed.push(w);
    for (const o of movable) placed.push(settle(o, placed));
  } else {
    const wanted = { ...w, startAt: Math.max(w.startAt, now) };
    const isFirst = (o) => isLaunchOf(o, wanted) || (o.startAt <= wanted.startAt && !isLaunchOf(wanted, o));
    for (const o of movable.filter(isFirst)) placed.push(settle(o, placed));
    placed.push(settle(wanted, placed));
    for (const o of movable.filter(o => !isFirst(o))) placed.push(settle(o, placed));
  }
  return [...over, ...placed].sort(byStart);
}

module.exports = { KINDS, WINDOW_STATES, place, endOf, lands, launches, isAhead, isRunning, isOver };
