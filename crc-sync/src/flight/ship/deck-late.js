'use strict';

// The windows for which the deck will not be set in time, as her cold jets stand and are towed now (docs/adr/0233). Pure: it warns, nothing is refused for it.
//   deckLate(world, ship, deck, now) -> [{ window, readyAt }]    `deck` deck/room.js's; readyAt: a full minute, mission time. From the moment a window is set until
//                                       its deck is ready or it is over, also while nothing has begun to move
// For the windows after the next one it is thought that each is flown for all its minutes, and that the jets stand where the tows before it leave them.

const { MINUTE_MS } = require('./limits.js');
const { deckWants } = require('./deck-wants.js');
const { windowsOf } = require('./reads.js');
const { isAhead, isRunning, endOf } = require('./windows.js');
const T = require('./deck/tows.js');

const waiting = ({ jets }) => Object.entries(jets).filter(([, j]) => j.queue !== null || j.state === 'TOWED').map(([side, j]) => ({ side, to: j.to }));
const movesTo = (deck, kind) => (deck.setFor === kind ? waiting(deck) : T.respotMoves(deck, kind, true));

/** The deck when those tows are over. */
function after(deck, moves, kind) {
  const jets = { ...deck.jets };
  for (const { side, to } of moves) jets[side] = { ...jets[side], state: to ? 'STANDING' : 'HANGAR', at: to, to: null, queue: null, isBelow: to === null };
  return { ...deck, jets, setFor: kind, towed: {} };
}

function deckLate(world, ship, deck, now) {
  const late = [];
  let [from, then] = [now, deck];
  for (const w of windowsOf(world, ship).filter(o => isAhead(o) || isRunning(o)).sort((a, b) => a.startAt - b.startAt)) {
    if (isRunning(w) && deckWants(world, ship) !== w.kind) continue; // its jets are off, the deck is set for the next one
    const moves = movesTo(then, w.kind), minutes = moves.length ? T.minutesFor(then, moves) : 0, readyAt = Math.ceil((from + minutes * MINUTE_MS) / MINUTE_MS) * MINUTE_MS;
    if (minutes > 0 && readyAt > (w.openedAt ?? w.startAt)) late.push({ window: w.id, readyAt });
    then = after(then, moves, w.kind);
    from = Math.max(endOf(w), from + minutes * MINUTE_MS);
  }
  return late;
}

module.exports = { deckLate };
