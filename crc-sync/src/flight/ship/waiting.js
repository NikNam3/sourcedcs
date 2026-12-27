'use strict';

// The jets that wait for a recovery (state page W8, W11, W12, L1, L3). Pure.
//   isWaiting(aircraft)             it has called and is not on its way down
//   waitingFor(world, ship, w)      those that wait for this window: their approach time lies in it; those without a time, or with one in no
//                                   window, wait for the next deck that lands
//   isTimeOff(world, aircraft)      its approach time lies in no window that lands: MARSHAL has to give another
//   needsTime(world, ship)          somebody waits without an approach time
//   endsDelta(world, ending)        these ship aircraft end, and were the last without a time: her Delta is over, as Derived

const { input } = require('../effects/kit.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');
const { endOf, lands, isAhead } = require('./windows.js');
const { windowsOf } = require('./reads.js');

const isWaiting = (a) => ['CHECKED_IN', 'ESTABLISHED'].includes(a.facts.recovery.state);
const timeOf = (a) => a.facts.recovery.values.approachAt;
const waiting = (world, ship) => shipAircraftOf(world, ship).filter(isWaiting);

/** Her windows somebody may still come down in, by their start. */
const decksOf = (world, ship) => windowsOf(world, ship).filter(w => lands(w) && (w.state === 'OPEN' || isAhead(w)));
const isIn = (at, w) => at !== null && at >= (w.openedAt ?? w.startAt) && at < endOf(w);

function waitingFor(world, ship, w) {
  const decks = decksOf(world, ship);
  return waiting(world, ship).filter(a => (decks.find(d => isIn(timeOf(a), d)) ?? decks[0])?.id === w.id);
}

const isTimeOff = (world, a) => isWaiting(a) && timeOf(a) !== null && !decksOf(world, a.ship).some(d => isIn(timeOf(a), d));
const needsTime = (world, ship) => waiting(world, ship).some(a => timeOf(a) === null);

function endsDelta(world, ending) {
  const without = (ship) => waiting(world, ship).filter(a => timeOf(a) === null);
  const ships = [...new Set(ending.map(id => world.shipAircraft[id].ship))];
  return ships.filter(ship => world.places[ship]?.facts.delta?.state === 'DELTA' && without(ship).length > 0 && without(ship).every(a => ending.includes(a.id)))
    .map(ship => input(ship, 'delta', 'clear'));
}

module.exports = { isWaiting, waitingFor, isTimeOff, needsTime, endsDelta, waiting };
