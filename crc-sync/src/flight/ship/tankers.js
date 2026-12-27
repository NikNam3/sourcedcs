'use strict';

// Recovery tankers and who refuels from them (state page machines G and T; ADR 0225). Pure.
//   isTanker(aircraft)                   it is one (facts/ship-aircraft/tanker.js)
//   tankersOf(world, ship)               the ACTIVE ones of the ship
//   tankerOfFlight(world, flightId)      the ship aircraft that is the tanker of this flight, or null
//   tankersDue(world, ship)              [{ window, launch }]: every recovery still to come or running that gets tankers, and the window its
//                                        tankers launch in: the last one for a launch before it that is not over, for a window for both
//                                        itself. null: none, so none can go
//   openTankings(world, flightId?)       the relations `tanking` in force, of one flight in either role when named
//   endTankings(relations)               these end, as Derived inputs

const { relationInput, relationsWhere, firstFlight } = require('../effects/kit.js');
const { shipAircraftOf, shipAircraftOfFlight } = require('../ship-aircraft/reads.js');
const { lands, launches, isAhead, isOver, isRunning } = require('./windows.js');
const { windowsOf } = require('./reads.js');

const OPEN = Object.freeze(['SENT', 'HAWKED', 'RECEIVING']);

const isTanker = (aircraft) => aircraft.facts.tanker.state !== 'NONE';
const tankersOf = (world, ship) => shipAircraftOf(world, ship).filter(isTanker);
const tankerOfFlight = (world, flightId) => shipAircraftOfFlight(world, flightId).find(isTanker) ?? null;

function launchOf(windows, w) {
  if (w.kind === 'BOTH') return w;
  return windows.filter(o => launches(o) && !isOver(o) && o.startAt < w.startAt).at(-1) ?? null;
}

function tankersDue(world, ship) {
  const windows = windowsOf(world, ship);
  return windows.filter(w => lands(w) && (isAhead(w) || isRunning(w)) && w.tankers > 0).map(window => ({ window, launch: launchOf(windows, window) }));
}

const openTankings = (world, flightId) => relationsWhere(world, 'tanking', OPEN, r => flightId === undefined || r.parties.some(p => p.flightId === flightId));
const endTankings = (relations) => relations.map(r => relationInput(firstFlight(r), 'tanking', r.id, 'end', {}));

module.exports = { OPEN, isTanker, tankersOf, tankerOfFlight, tankersDue, openTankings, endTankings };
