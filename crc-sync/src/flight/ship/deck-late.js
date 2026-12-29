'use strict';

// The windows for which the deck will not be set in time, as her cold jets stand and are towed now (docs/adr/0233). Pure: it warns, nothing is refused for it.
//   deckLate(world, ship, deck, now, minutesOf) -> [{ window, readyAt }]    `deck` deck/room.js's; minutesOf(kinds) deck/thoughts.js `series`, null while nobody knows; readyAt: a full minute, mission time. From the moment a window is set until
//                                       its deck is ready or it is over, also while nothing has begun to move
// For the windows after the next one it is thought that each is flown for all its minutes, and that the jets stand where the tows before it leave them.

const { MINUTE_MS } = require('./limits.js');
const { deckWants } = require('./deck-wants.js');
const { windowsOf } = require('./reads.js');
const { isAhead, isRunning, endOf } = require('./windows.js');

function deckLate(world, ship, deck, now, minutesOf) {
  const isSetForNext = (w) => isRunning(w) && deckWants(world, ship) !== w.kind; // its jets are off, the deck is set for the next one
  const windows = windowsOf(world, ship).filter(o => isAhead(o) || isRunning(o)).sort((a, b) => a.startAt - b.startAt).filter(w => !isSetForNext(w));
  const minutes = windows.length ? minutesOf(windows.map(w => w.kind)) : null, late = [];
  if (minutes?.length !== windows.length) return late;
  let from = now;
  for (const [i, w] of windows.entries()) {
    const readyAt = Math.ceil((from + minutes[i] * MINUTE_MS) / MINUTE_MS) * MINUTE_MS;
    if (minutes[i] > 0 && readyAt > (w.openedAt ?? w.startAt)) late.push({ window: w.id, readyAt });
    from = Math.max(endOf(w), from + minutes[i] * MINUTE_MS);
  }
  return late;
}

module.exports = { deckLate };
