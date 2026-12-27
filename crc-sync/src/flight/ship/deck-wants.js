'use strict';

// What a ship's flight deck should be set for now, by her air plan (ADR 0227). Pure.
//   deckWants(world, ship) -> LAUNCH, RECOVERY, BOTH, or null: nothing is planned

const { windowsOf, runningWindow } = require('./reads.js');
const { isAhead } = require('./windows.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const isListed = (a, event) => ['LISTED', 'UP_AND_READY'].includes(a.facts.launch.state) && (a.facts.launch.values.event ?? event) === event;

/** The window that runs, unless it is a launch whose jets are off: then the next one, and it stays so: who comes late finds the catapults of the landing area. */
function deckWants(world, ship) {
  const next = windowsOf(world, ship).filter(isAhead).sort((a, b) => a.startAt - b.startAt)[0] ?? null, running = runningWindow(world, ship);
  if (running?.kind !== 'LAUNCH' || !next) return (running ?? next)?.kind ?? null;
  const jets = shipAircraftOf(world, ship), hasBegun = jets.some(a => a.facts.launch.values.offAt >= running.openedAt && a.facts.launch.values.offAt !== null);
  const isDone = hasBegun && (world.places[ship].facts.deckJets.values.setFor === next.kind || !jets.some(a => isListed(a, running.event)));
  return (isDone ? next : running).kind;
}

module.exports = { deckWants };
