'use strict';

// The number of a window nobody gave one: every launch and recovery is an event's (CV NATOPS 3.1, the air plan). Pure.
//   eventFor(windows, { kind, startAt })   a recovery is the first launch's before it whose jets no recovery brings back yet; anything else is the next event

const HIGHEST = 99;

function eventFor(windows, { kind, startAt }) {
  const planned = windows.filter(w => w.event !== null && w.state !== 'CANCELLED');
  const isBroughtBack = (event) => planned.some(w => w.kind === 'RECOVERY' && w.event === event);
  const out = kind === 'RECOVERY' ? planned.filter(w => w.kind !== 'RECOVERY' && (w.openedAt ?? w.startAt) < startAt && !isBroughtBack(w.event)) : [];
  if (out.length) return Math.min(...out.map(w => w.event));
  return Math.max(0, ...windows.map(w => w.event ?? 0)) % HIGHEST + 1;
}

module.exports = { eventFor };
